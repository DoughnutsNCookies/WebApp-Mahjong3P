"""Teaches the chess AI's player to copy a rule-based bot, as a head start for train.py --init-from.

    py training/imitate.py --teacher tuned --init training/runs/chess1/latest.pt --out training/runs/chess2-start.pt

Only the player is taught; a coach from --init is kept as it is. Rounds are played by the teacher with some of the
learner's own moves and a few random ones mixed in, so it also sees positions the teacher would never get into."""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from evaluate import evaluate, model_policy
from mj_env import GameServer
from model import PolicyValue


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--teacher", default="tuned")
    ap.add_argument("--init", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--hidden", type=int, default=512)
    ap.add_argument("--servers", type=int, default=16)
    ap.add_argument("--envs", type=int, default=256)
    ap.add_argument("--minutes", type=float, default=15)
    ap.add_argument("--lr", type=float, default=5e-4)
    args = ap.parse_args()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    rng = np.random.default_rng(1)
    servers = [GameServer(args.envs, seed=1000 + i, game="chess", teacher=args.teacher) for i in range(args.servers)]
    batches = [s.read() for s in servers]
    sizes = {"obs": batches[0].obs.shape[1], "actions": batches[0].mask.shape[1], "priv": batches[0].priv.shape[1]}
    model = PolicyValue(sizes["obs"], sizes["actions"], sizes["priv"], args.hidden).to(device)
    if args.init:
        model.load_state_dict(torch.load(args.init, map_location=device)["model"])
    opt = torch.optim.Adam(model.actor.parameters(), lr=args.lr)
    t0, step, seen = time.time(), 0, 0
    right = total = 0.0
    while time.time() - t0 < args.minutes * 60:
        for g in opt.param_groups:
            g["lr"] = args.lr * max(0.05, 1 - (time.time() - t0) / (args.minutes * 60))
        obs = torch.from_numpy(np.concatenate([b.obs for b in batches])).to(device)
        mask_np = np.concatenate([b.mask for b in batches])
        mask = torch.from_numpy(mask_np).to(device)
        label_np = np.concatenate([b.env_player[:, 1] >> 3 for b in batches])
        label = torch.from_numpy(label_np).long().to(device)
        real = mask.sum(1) > 1  # forced moves teach nothing
        logits = model.logits(obs, mask)
        for _ in range(2):
            loss = F.cross_entropy(logits[real], label[real])
            opt.zero_grad()
            loss.backward()
            opt.step()
            logits = model.logits(obs, mask)
        guess = logits.argmax(-1)
        right += (guess == label)[real].sum().item()
        total += real.sum().item()
        # Who moves: mostly the teacher, a fifth the learner, a few at random.
        move = label_np.copy()
        r = rng.random(len(move))
        own = r < 0.2
        move[own] = guess.cpu().numpy()[own]
        for i in np.flatnonzero(r > 0.97):
            move[i] = rng.choice(np.flatnonzero(mask_np[i]))
        at = 0
        for s, b in zip(servers, batches):
            s.send(move[at:at + len(b.obs)])
            at += len(b.obs)
        batches = [s.read() for s in servers]
        step += 1
        seen += len(move)
        if step % 500 == 0:
            print(f"{(time.time() - t0) / 60:.1f} min, {seen / 1e6:.1f}M decisions: same move as {args.teacher} {100 * right / total:.1f}%", flush=True)
            right = total = 0.0
    for s in servers:
        s.close()
    torch.save({"model": model.state_dict(), "opt": opt.state_dict(), "update": 0, **sizes}, args.out)
    r = evaluate(model_policy(model.eval(), device), 4000, "tuned", seed=4242, game="chess")
    print(f"saved {args.out}: {r['rm_per_round']:+.2f} RM/round +/- {r['margin']:.2f} against two {args.teacher} bots")


if __name__ == "__main__":
    main()
