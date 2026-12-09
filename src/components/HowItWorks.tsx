export function HowItWorks() {
  return (
    <section className="architecture-section" aria-labelledby="how-it-works-title">
      <div className="section-head">
        <h2 id="how-it-works-title" className="section-title">
          How LocQR Protects Data in Plain Sight
        </h2>
        <span className="section-kicker">ZERO-KNOWLEDGE · CLIENT-SIDE ONLY</span>
      </div>

      <div className="steps-grid">
        <article className="step-card">
          <span className="step-index">01 / INPUT</span>
          <h3 className="step-heading">Enter Sensitive Content</h3>
          <p className="step-body">
            Type a private note, link, or account credential. Content stays in browser memory
            and is never transmitted to any server.
          </p>
        </article>

        <article className="step-card">
          <span className="step-index">02 / ENCRYPT</span>
          <h3 className="step-heading">Derive Key &amp; Seal</h3>
          <p className="step-body">
            Web Crypto derives a 256-bit key via PBKDF2-SHA256 with a fresh random salt and
            seals your data using authenticated AES-256-GCM.
          </p>
        </article>

        <article className="step-card">
          <span className="step-index">03 / ENCODE</span>
          <h3 className="step-heading">Encode as Standard QR</h3>
          <p className="step-body">
            Only the opaque ciphertext is written into the QR matrix. Third-party cameras see
            random base64url bytes — never your plaintext.
          </p>
        </article>

        <article className="step-card">
          <span className="step-index">04 / UNLOCK</span>
          <h3 className="step-heading">Scan &amp; Decrypt Offline</h3>
          <p className="step-body">
            Scan with LocQR&apos;s built-in camera or image reader and provide your key. Tampered
            or mistyped payloads are rejected automatically.
          </p>
        </article>
      </div>

      <div className="spec-strip" aria-label="Cryptographic specifications">
        <div className="spec-item">
          <span className="spec-label">Cipher</span>
          <span className="spec-value">AES-256-GCM</span>
        </div>
        <div className="spec-item">
          <span className="spec-label">Key Derivation</span>
          <span className="spec-value">PBKDF2 · 250k SHA-256</span>
        </div>
        <div className="spec-item">
          <span className="spec-label">Per-QR Entropy</span>
          <span className="spec-value">128-bit Salt · 96-bit IV</span>
        </div>
        <div className="spec-item">
          <span className="spec-label">Architecture</span>
          <span className="spec-value">Offline PWA · 0 Servers</span>
        </div>
      </div>
    </section>
  )
}
