# LocQR 🔒

**Hide sensitive data in plain sight.**  
LocQR is an offline-ready Progressive Web App (PWA) for generating and scanning encrypted QR codes. Lock URLs, notes, credentials, or any text inside a standard QR code using local Web Crypto encryption. Even if someone scans the QR code with a regular phone camera or third-party app, the content remains completely unreadable without the decryption key.

---

## ✨ Features

- **Encrypted Payloads:** Encrypts data with **AES-256-GCM** + **PBKDF2-SHA256 (250,000 iterations)** before encoding it into a QR matrix—no plaintext or content type is ever exposed in the QR image.
- **Built-in Secure Scanner:** Scan and decrypt LocQR codes seamlessly via live camera, drag-and-drop image upload, or ciphertext paste.
- **Plain-Sight Safe:** Inspect exactly what standard cameras see (`LOCQR1:...`), customize error correction (`L`/`M`/`Q`/`H`), add an optional printed public label, and export high-DPI PNG cards, SVG vectors, or print-ready layouts.
- **Zero-Knowledge Architecture:** Encryption, decryption, and QR scanning happen 100% locally in your browser; your keys and data never leave your device.
- **Installable Offline PWA:** Caches all assets via Workbox service worker so LocQR works reliably even with airplane mode enabled.

---

## 🛡️ How It Works

1. **Enter Content:** Choose **Note / Text**, **URL / Link**, or **Credentials** and enter your secret payload.
2. **Set a Key / Password:** Type a passphrase or generate a high-entropy passphrase. LocQR derives a 256-bit key via `PBKDF2-SHA256` (250k iterations, unique 128-bit salt, 96-bit IV) and seals the payload using `AES-256-GCM` via the native Web Crypto API.
3. **Generate QR:** Only the authenticated ciphertext (`LOCQR1:<base64url>`) is encoded into a standard QR code.
4. **Scan & Unlock:** Standard QR readers display only scrambled ciphertext. Scanning with **LocQR** and entering the key verifies authenticity and reveals the original content (with automatic 60-second screen clearing).

---

## 🚀 Development & Deployment (`gh-pages`)

### Local Development

```bash
npm install
npm run dev
```

### Run Tests & Production Build

```bash
npm test
npm run build
```

### Deploy to GitHub Pages (`gh-pages`)

LocQR is configured with `base: '/LocQR/'` in `vite.config.ts` for hosting at `https://super-sam.github.io/LocQR/`.

**Option 1 — Manual deploy via `gh-pages`:**
```bash
npm run deploy
```

**Option 2 — Automatic CI deploy via GitHub Actions:**
Push to `main` and [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) will automatically test, build `dist/`, and publish it to the `gh-pages` branch. In your repository settings (**Settings → Pages**), set the source branch to `gh-pages` (`/ (root)`).
