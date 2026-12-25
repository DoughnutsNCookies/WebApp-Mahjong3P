"""Teaches the chess AI from lessons made by scripts/chess-teach.ts: positions with what each of its best few moves
really earns. The player is pushed towards the moves that earn more, and held close to how it plays already.

    py training/improve.py --init training/runs/chess2/latest.pt --lessons training/runs/teach1 --out training/runs/chess3.pt

The averages are noisy, so nothing is judged on the positions it learned from: a tenth is kept aside, and the version
kept is the one whose moves earn most there (an honest estimate: its choices never saw those numbers)."""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from evaluate import evaluate, model_policy
from model import PolicyValue

MOVES = 6


def load(folder: Path, obs: int):
    kind = np.dtype([("obs", "<f2", obs), ("slot", "<i2", MOVES), ("sen", "<f4", MOVES)])
    parts = []
    for f in sorted(folder.glob("*.bin"), key=lambda p: int(p.stem)):
        raw = np.fromfile(f, np.uint8)
        parts.append(raw[: len(raw) // kind.itemsize * kind.itemsize].view(kind))
    return parts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--init", type=Path, required=True)
    ap.add_argument("--lessons", type=Path, nargs="+", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--epochs", type=int, default=10)
    ap.add_argument("--batch", type=int, default=8192)
    ap.add_argument("--lr", type=float, default=4e-4)
    ap.add_argument("--stay", type=float, default=0.02, help="how strongly it is held to its old play")
    ap.add_argument("--deals", type=int, default=8000)
    args = ap.parse_args()
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    ck = torch.load(args.init, map_location=dev)
    hidden = ck["model"]["actor.0.0.weight"].shape[0]
    make = lambda: PolicyValue(ck["obs"], ck["actions"], ck["priv"], hidden).to(dev)
    model, old = make(), make()
    model.load_state_dict(ck["model"])
    old.load_state_dict(ck["model"])
    old.eval()
    parts = [p for folder in args.lessons for p in load(folder, ck["obs"])]
    # Whole rounds stay on one side: the end of every file is the part kept aside.
    train = np.concatenate([p[: int(len(p) * 0.9)] for p in parts])
    test = np.concatenate([p[int(len(p) * 0.9):] for p in parts])
    print(f"{len(train):,} lessons, {len(test):,} kept aside", flush=True)

    def tensors(d):
        slot = torch.from_numpy(d["slot"].astype(np.int64)).to(dev)
        sen = torch.from_numpy(d["sen"].copy()).to(dev)
        real = slot >= 0
        mean = (sen * real).sum(1, keepdim=True) / real.sum(1, keepdim=True)
        return torch.from_numpy(d["obs"].copy()).to(dev), slot.clamp(min=0), (sen - mean) * real / 100, real  # RM, relative

    tr, te = tensors(train), tensors(test)

    def scores(m, obs, slot, real):
        return m.actor(obs.float()).gather(1, slot).masked_fill(~real, -1e9)  # only the moves that were tried

    @torch.no_grad()
    def held_out(m):
        gain, changed = [], 0
        for i in torch.arange(len(te[0]), device=dev).split(65536):
            obs, slot, rm, real = (t[i] for t in te)
            pick = scores(m, obs, slot, real).argmax(1, keepdim=True)
            gain.append((rm.gather(1, pick) - rm[:, :1]).squeeze(1))  # the first move is what the old player chose
            changed += (pick != 0).sum().item()
        g = torch.cat(gain)
        return g.mean().item(), 2 * g.std().item() / len(g) ** 0.5, changed / len(g)

    opt = torch.optim.AdamW(model.actor.parameters(), lr=args.lr, weight_decay=1e-3)
    n, best, steps = len(tr[0]), (0.0, None), args.epochs * (len(tr[0]) // args.batch + 1)
    done = 0
    for epoch in range(args.epochs):
        for i in torch.randperm(n, device=dev).split(args.batch):
            for g in opt.param_groups:
                g["lr"] = args.lr * max(0.05, 1 - done / steps)
            done += 1
            obs, slot, rm, real = (t[i] for t in tr)
            logp = F.log_softmax(scores(model, obs, slot, real), 1)
            with torch.no_grad():
                was = F.log_softmax(scores(old, obs, slot, real), 1)
            p = logp.exp()
            earn = (p * rm).sum(1).mean()
            drift = (was.exp() * (was - logp) * real).sum(1).mean()
            loss = -earn + args.stay * drift
            opt.zero_grad()
            loss.backward()
            opt.step()
        gain, margin, changed = held_out(model)
        print(f"epoch {epoch + 1}: {gain * 100:+.2f} sen per decision on the positions kept aside (+/- {margin * 100:.2f}), {changed:.1%} of moves changed", flush=True)
        if gain > best[0]:
            best = (gain, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()})
    if best[1] is None:
        print("nothing learned that holds up; not saved")
        return
    model.load_state_dict(best[1])
    torch.save({"model": model.state_dict(), "opt": None, "update": 0, **{k: ck[k] for k in ("obs", "actions", "priv")}}, args.out)
    for name, m in (("before", old), ("after", model.eval())):
        r = evaluate(model_policy(m, dev), args.deals, "tuned", seed=31337, game="chess")
        print(f"{name}: {r['rm_per_round']:+.3f} RM/round +/- {r['margin']:.3f} against two tuned bots", flush=True)
        if name == "before":
            base = np.array(r["per_deal"])
        else:
            d = np.array(r["per_deal"]) - base
            print(f"better by {d.mean():+.3f} +/- {2 * d.std(ddof=1) / len(d) ** 0.5:.3f} on the same deals")


if __name__ == "__main__":
    main()
