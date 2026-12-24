# The menu's background

A mahjong table rendered in Blender (Cycles) as layers by distance, moved in the browser by `src/ui/MenuScene.tsx`.
Sean picked this scene from three drafts (2026-12-24). Wide and tall, night and day, one set of tiles per game.

```
py art/menu/faces.py <work>/faces                                            # tile faces (Pillow, Windows' KaiTi font)
blender -b -P art/menu/table.py -- <work>/faces <work>/final wide night 2400 320   # also: wide day 2400, tall night 1200, tall day 1200
py art/menu/pack.py <work>/final                                             # writes public/menu and src/ui/menu-layers.json
```

Add `preview` at the end of the Blender line for a quick look at the whole scene. All 44 layers take a few minutes on an RTX 5090.
