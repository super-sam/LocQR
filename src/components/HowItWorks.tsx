export function HowItWorks() {
  return (
    <section className="md-how-section" aria-labelledby="how-it-works-title">
      <div className="md-section-head">
        <h2 id="how-it-works-title" className="md-section-title">
          How LocQR Protects Data in Plain Sight
        </h2>
        <span className="mobile-swipe-hint" aria-hidden="true">
          Swipe →
        </span>
      </div>

      <div
        id="how-it-works-scroller"
        className="md-steps-track"
        role="region"
        aria-label="How LocQR works steps"
      >
        <article className="md-step-card">
          <span className="md-step-num">1</span>
          <h3 className="md-step-title">Add your data</h3>
          <p className="md-step-desc">
            Type text, a link, login details, or pick an image. Everything stays on your device.
          </p>
        </article>

        <article className="md-step-card">
          <span className="md-step-num">2</span>
          <h3 className="md-step-title">Lock with a key</h3>
          <p className="md-step-desc">
            Add a password to seal with AES-256-GCM, or leave it blank for a standard QR.
          </p>
        </article>

        <article className="md-step-card">
          <span className="md-step-num">3</span>
          <h3 className="md-step-title">Share anywhere</h3>
          <p className="md-step-desc">
            Regular phone cameras only see scrambled ciphertext — never your secret.
          </p>
        </article>

        <article className="md-step-card">
          <span className="md-step-num">4</span>
          <h3 className="md-step-title">Scan &amp; unlock</h3>
          <p className="md-step-desc">
            Scan offline in LocQR and enter your password to reveal the original content.
          </p>
        </article>
      </div>

      <p className="md-safety-note">
        No servers, no cloud uploads, no accounts — safe to use even in Airplane Mode.
      </p>
    </section>
  )
}
