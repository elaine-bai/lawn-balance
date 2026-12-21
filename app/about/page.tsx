import Link from "next/link";

const PROMO_VIDEO_URL = process.env.NEXT_PUBLIC_PROMO_VIDEO_URL ?? "";

export default function AboutPage() {
  const isEmbed =
    PROMO_VIDEO_URL.includes("youtube.com") ||
    PROMO_VIDEO_URL.includes("youtu.be") ||
    PROMO_VIDEO_URL.includes("vimeo.com");

  return (
    <div className="min-h-screen bg-[#EEF4F2] text-[#0F2A33]">
      <header className="flex flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-10">
        <div className="flex flex-wrap items-center gap-5">
          <Link href="/" className="flex items-center gap-2.5 no-underline">
            <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
              <circle cx="16" cy="16" r="15" fill="none" stroke="#157A41" strokeWidth="2" />
              <path
                d="M8 22c4-1 6-5 8-12 2 7 4 11 8 12"
                fill="none"
                stroke="#157A41"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M8 22h16"
                stroke="#1677C9"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <span className="font-[family-name:var(--font-sora)] text-xl font-bold tracking-tight text-[#0F2A33]">
              Lawn<span className="text-[#157A41]">BALANCE</span>
            </span>
          </Link>

          <nav className="flex items-center gap-1 rounded-full border border-[#C9D6D4] bg-white/70 p-1 text-xs font-semibold">
            <Link
              href="/"
              className="rounded-full px-3.5 py-1.5 text-[#4A5F66] no-underline hover:text-[#0F2A33]"
            >
              Planner
            </Link>
            <Link
              href="/about"
              className="rounded-full bg-[#0F2A33] px-3.5 py-1.5 text-white no-underline"
            >
              How it works
            </Link>
          </nav>
        </div>

        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-full bg-[#157A41] px-5 text-sm font-semibold text-white no-underline hover:bg-[#0E5A2F]"
        >
          Open Planner →
        </Link>
      </header>

      <main className="mx-auto flex max-w-[920px] flex-col gap-6 px-5 pb-14 pt-2 sm:px-10">
        {/* Video Hero */}
        <section className="flex flex-col gap-5 rounded-3xl bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="m-0 font-[family-name:var(--font-sora)] text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              Keep nitrogen in your grass, not the Sound.
            </h1>
            <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#157A41]">
              45s overview
            </span>
          </div>

          <div className="relative overflow-hidden rounded-2xl bg-[#0F2A33]">
            {PROMO_VIDEO_URL ? (
              isEmbed ? (
                <iframe
                  src={PROMO_VIDEO_URL}
                  title="LawnBALANCE overview video"
                  className="aspect-video w-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <video
                  src={PROMO_VIDEO_URL}
                  poster="/video/promo-thumb.jpg"
                  controls
                  playsInline
                  className="aspect-video w-full bg-black"
                />
              )
            ) : (
              <div className="relative aspect-video w-full overflow-hidden">
                <img
                  src="/icons/grass/cool.jpg"
                  alt="Sunlit green lawn background"
                  className="h-full w-full scale-105 object-cover brightness-90"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#0F2A33]/85 via-[#0F2A33]/55 to-[#157A41]/40" />

                <div className="absolute inset-0 flex items-center justify-between gap-6 px-6 sm:px-12">
                  <div className="flex items-center gap-4 sm:gap-5">
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white/95 shadow-2xl ring-4 ring-white/25 sm:h-20 sm:w-20">
                      <svg width="36" height="36" viewBox="0 0 32 32" aria-hidden="true">
                        <circle cx="16" cy="16" r="15" fill="none" stroke="#157A41" strokeWidth="2" />
                        <path
                          d="M8 22c4-1 6-5 8-12 2 7 4 11 8 12"
                          fill="none"
                          stroke="#157A41"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                        />
                        <path
                          d="M8 22h16"
                          stroke="#1677C9"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>
                    <div className="flex flex-col gap-1 text-white">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8FD8AC]">
                        45-Second Demo
                      </span>
                      <span className="font-[family-name:var(--font-sora)] text-xl font-bold leading-tight sm:text-3xl">
                        LawnBALANCE
                      </span>
                      <span className="text-xs text-white/85 sm:text-sm">
                        Smarter watering &amp; feeding · Long Island Sound &amp; beyond
                      </span>
                    </div>
                  </div>

                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white/95 text-[#157A41] shadow-xl ring-4 ring-white/30 sm:h-20 sm:w-20">
                    <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M8 5v14l11-7z" fill="currentColor" />
                    </svg>
                  </div>
                </div>

                <div className="absolute bottom-3.5 right-4">
                  <span className="rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white">
                    0:45 · Coming soon
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 3 Icon-First Visual Steps */}
        <section className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <article className="flex flex-col items-center gap-3 rounded-3xl bg-white p-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E2F5EA] text-[#157A41]">
              <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M12 21s-6-5.6-6-10a6 6 0 1 1 12 0c0 4.4-6 10-6 10z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="11" r="2.2" fill="currentColor" />
              </svg>
            </div>
            <h2 className="m-0 font-[family-name:var(--font-sora)] text-base font-semibold">
              1. Trace your yard
            </h2>
            <p className="m-0 text-xs text-[#4A5F66]">Front, back, or auto-measure</p>
          </article>

          <article className="flex flex-col items-center gap-3 rounded-3xl bg-white p-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E6F0F8] text-[#1677C9]">
              <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11.5 3.3 3.3 0 0 0 7 18zM9 21l1-2M14 21l1-2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h2 className="m-0 font-[family-name:var(--font-sora)] text-base font-semibold">
              2. Check rain &amp; law
            </h2>
            <p className="m-0 text-xs text-[#4A5F66]">Live weather, soil &amp; state caps</p>
          </article>

          <article className="flex flex-col items-center gap-3 rounded-3xl bg-white p-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E2F5EA] text-[#157A41]">
              <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M5 20c0-8 5-14 14-15-1 9-7 14-15 14M5 20l7-7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h2 className="m-0 font-[family-name:var(--font-sora)] text-base font-semibold">
              3. Apply when safe
            </h2>
            <p className="m-0 text-xs text-[#4A5F66]">Right day, right amount, 0% P</p>
          </article>
        </section>

        <p className="m-0 text-center text-xs text-[#4A5F66]">
          Open-Meteo · NWS · USDA SSURGO · EPA WaterSense · NYSDEC · NYS Orthoimagery
        </p>
      </main>
    </div>
  );
}
