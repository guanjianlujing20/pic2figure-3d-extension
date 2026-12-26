# Pic2Figure 3D Viewer & Converter (Chrome / Edge Extension)

A free, open-source, **100% offline local 3D model viewer and 9-format mesh converter** browser extension (Manifest V3) powered by Three.js — built by [Pic2Figure](https://pic2figure.com/).

![Pic2Figure 3D Viewer & Converter Preview](./store-assets/screenshot-1280x800.png)

![Wireframe & 3D Bounding-Box Mesh Inspector](./store-assets/screenshot-2-wireframe-bounds-1280x800.png)

- **Install from Chrome Web Store (`v1.0.2` Live):** [Pic2Figure 3D Viewer & Converter on Chrome Web Store](https://chromewebstore.google.com/detail/pic2figure-3d-viewer-conv/npkmeegammpaihjiedhiimohemcngnjj) · [Two-Way Sync Overview](https://pic2figure.com/chrome-extension)
- **Video Demos (YouTube `@pic2figure`):** [18s Chrome Extension Demo](https://www.youtube.com/watch?v=XXvJIWsGlRM) · [Bambu Lab & Resin STL Demo](https://www.youtube.com/watch?v=ZALwy77pBu0) · [D&D Mini STL Short](https://www.youtube.com/shorts/1BgWHJOIBTk) · [日本語STLガイド動画](https://www.youtube.com/shorts/73PtVrtwhNA) · [35s Product Walkthrough](https://www.youtube.com/watch?v=GXSYpgxt_tk)
- **Online Web Version (no install needed):** [pic2figure.com/viewer](https://pic2figure.com/viewer) · [pic2figure.com/convert](https://pic2figure.com/convert)
- **Private AI Image-to-3D Generator (1–4 Photos → GLB, STL, OBJ, USDZ):** [pic2figure.com](https://pic2figure.com/) · [Image to STL](https://pic2figure.com/image-to-stl) · [日本語 Image to STL](https://pic2figure.com/image-to-stl-ja) · [Bambu Lab STL](https://pic2figure.com/bambu-lab-image-to-stl) · [Resin Figure STL](https://pic2figure.com/resin-figure-stl-generator) · [D&D Miniature STL](https://pic2figure.com/dnd-character-to-stl) · [VTuber to 3D](https://pic2figure.com/vtuber-to-3d-model)
- **12-Model Image-to-3D Benchmark:** [pic2figure.com/blog/image-to-3d-model-benchmark](https://pic2figure.com/blog/image-to-3d-model-benchmark)

## Features

- **100% Browser-Local Privacy:** Your 3D files never leave your computer. External URLs referenced inside untrusted `.gltf`/`.obj`/`.fbx`/`.dae` files are blocked automatically.
- **Two-Way Pic2Figure Sync (`v1.0.2`):**
  - **Right-click any web image → 3D:** Right-click any character portrait, prop art, or product image on the web and choose *"Turn image into 3D model on Pic2Figure"* to send it straight into your private Pic2Figure workspace.
  - **1-Click Inspect in Extension:** Open any generated Pic2Figure `.glb` directly in the offline Three.js wireframe, bounding-box, and PNG snapshot studio.
- **9 Import Formats:** `GLB`, `GLTF` (with companion `.bin` & textures), `STL` (binary & ASCII), `OBJ` (+ `.mtl` & textures), `FBX`, `3MF`, `PLY` (with vertex colors), `DAE` (COLLADA), and Apple `USDZ`.
- **6 Export Formats:** Binary `STL` (3D printing ready), `GLB`, `GLTF`, `OBJ`, Binary `PLY`, and Apple `USDZ`.
- **Real-Time 3D Inspector:** 360° orbit camera, wireframe mode, studio `RoomEnvironment` PBR lighting, ground grid, bounding-box overlay, triangle/vertex/mesh/material counts, `W × H × D` dimensions, exposure slider, and one-click PNG snapshots.
- **Minimal Permissions:** Only requests `contextMenus` and temporary `storage` (`chrome.storage.session`) with `externally_connectable` strictly scoped to `https://pic2figure.com/*` (zero host permissions, zero tracking).

## Local Development & Unpacked Install

```bash
npm install
npm run build
```

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.

To generate a Chrome Web Store / Edge Add-ons upload archive:

```bash
npm run zip
```

## License

MIT — see [LICENSE](./LICENSE).
