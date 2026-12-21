import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import PlayerSearch from "./PlayerSearch";
import { enterDelay } from "../utils/scrollReveal";

const COURT_LETTERS = [
  { char: "C", id: 0 },
  { char: "O", id: 1 },
  { char: "U", id: 2 },
  { char: "R", id: 3 },
  { char: "T", id: 4 },
];

const VISION_LETTERS = [
  { char: "V", id: 0 },
  { char: "I", id: 1 },
  { char: "S", id: 2 },
  { char: "I", id: 3 },
  { char: "O", id: 4 },
  { char: "N", id: 5 },
];

// Horizontal center of the rim inside a hoop wrapper: half of .cv-net-svg's 86px width (Home.css).
const RIM_CENTER_OFFSET = 43;
// The hoop wrapper's CSS width. On phones Home.css draws the hoops smaller (--cv-hoop-scale), so the
// px distances below shrink by the same measured factor.
const HOOP_WIDTH = 175;

// The hero UI (subtitle, search, buttons) fades out over the first 12% of the intro. Once it is
// fully transparent it also stops taking clicks, so the invisible search can't be hit by accident.
const isHeroUiHidden = p => p >= 0.12;
const heroUiVars = p => {
  const opacity = Math.max(0, 1 - p / 0.12);
  return { '--cv-ui-op': opacity, '--cv-ui-pointer': opacity > 0 ? 'auto' : 'none' };
};

// The cinematic scroll intro, for signed-out visitors only: Home doesn't mount it otherwise, so
// none of this scroll work runs for signed-in users.
export default function HomeIntro({ onPlayerClick }) {
  // 3D Court Scroll Effect
  const heroRef = useRef(null);
  const uiRef = useRef(null);

  useEffect(() => {
    // Under reduced motion the intro is a still title card: no scroll-linked sequence, and
    // Home.css shrinks the wrapper to one screen. Re-checked if the preference changes.
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const onScroll = () => {
      const scrollY = window.scrollY;
      if (!heroRef.current) return;
      const el = heroRef.current;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Majestic, cinematic scroll pace matching 320vh hero wrapper: animation plays gracefully over 2.0 viewport heights
      const p = Math.min(Math.max(scrollY / (vh * 2.0), 0), 1);

      // Dual Rim positions relative to the stage center, where the balls sit at translate(0, 0).
      // Measured from the DOM because the hoops are placed in mixed units (4.2vw + fixed px),
      // so any vw ratio only lines up at one screen width.
      const stageRect = el.querySelector('.cv-hero-sticky').getBoundingClientRect();
      const stageCenterX = stageRect.left + stageRect.width / 2;
      const hoopRightRect = el.querySelector('.cv-hoop-front-right').getBoundingClientRect();
      const hoopLeftRect = el.querySelector('.cv-hoop-front-left').getBoundingClientRect();
      // Rim center = middle of the 86px net SVG at the hoop's inner edge (left one is mirrored).
      const hoopScale = hoopRightRect.width / HOOP_WIDTH;
      const hoopRightX = hoopRightRect.left + RIM_CENTER_OFFSET * hoopScale - stageCenterX;
      const hoopLeftX = hoopLeftRect.right - RIM_CENTER_OFFSET * hoopScale - stageCenterX;
      const hoopDY = 0;

      // ── 1. DUAL LETTER-BY-LETTER PAPER-ROLL FOLD (p: 0 → 0.40)
      const foldProgress = Math.min(1, p / 0.40);
      el.style.setProperty('--cv-fold-p', foldProgress);

      const titleOp = p >= 0.40 ? 0 : Math.max(0, 1 - Math.pow(p / 0.40, 2.0));
      const titleDisplay = p >= 0.40 ? 'none' : 'flex';
      el.style.setProperty('--cv-title-op', titleOp);
      el.style.setProperty('--cv-title-display', titleDisplay);

      // ── 2. DUAL HOOP BASELINE UNFOLDING (p: 0.15 → 0.48)
      const hoopUnfold = Math.min(1, Math.max(0, (p - 0.15) / 0.33));
      const hoopOp = Math.min(1, hoopUnfold * 1.5);
      el.style.setProperty('--cv-hoop-unfold', hoopUnfold);
      el.style.setProperty('--cv-hoop-op', hoopOp);

      let bCourtOp = 0, bCourtX = 0, bCourtY = 0, bCourtRot = 0, bCourtScale = 1;
      let bVisionOp = 0, bVisionX = 0, bVisionY = 0, bVisionRot = 0, bVisionScale = 1;
      let shadowOp = 0;
      let netSwishScale = 1, netSwishY = 1, rimFlex = 0;

      // ── 3. DUAL BALL TRAJECTORIES
      if (p <= 0.40) {
        // Phase 1: Dual balls gradually materialize and gather from COURT (left) and VISION (right) text
        const courtStartX = -vw * 0.12, courtEndX = -vw * 0.18;
        bCourtX = courtStartX + foldProgress * (courtEndX - courtStartX);
        bCourtY = 0;
        bCourtScale = 0.20 + foldProgress * 0.80;
        bCourtOp = foldProgress > 0.05 ? Math.min(1, (foldProgress - 0.05) * 2.5) : 0;
        bCourtRot = -foldProgress * 720; // roll left

        const visionStartX = vw * 0.12, visionEndX = vw * 0.18;
        bVisionX = visionStartX + foldProgress * (visionEndX - visionStartX);
        bVisionY = 0;
        bVisionScale = 0.20 + foldProgress * 0.80;
        bVisionOp = foldProgress > 0.05 ? Math.min(1, (foldProgress - 0.05) * 2.5) : 0;
        bVisionRot = foldProgress * 720; // roll right

        shadowOp = bCourtOp * 0.6;
      } else if (p <= 0.65) {
        // Phase 2: Both balls roll outward across the floor toward the key boxes
        bCourtOp = 1; bVisionOp = 1;
        bCourtScale = 1; bVisionScale = 1;
        const rP = (p - 0.40) / 0.25;

        const courtStartX = -vw * 0.18, courtEndX = hoopLeftX * 0.60;
        bCourtX = courtStartX + rP * (courtEndX - courtStartX);
        bCourtY = Math.sin(rP * Math.PI * 2) * 5;
        bCourtRot = -720 - rP * 880;

        const visionStartX = vw * 0.18, visionEndX = hoopRightX * 0.60;
        bVisionX = visionStartX + rP * (visionEndX - visionStartX);
        bVisionY = Math.sin(rP * Math.PI * 2) * 5;
        bVisionRot = 720 + rP * 880;

        shadowOp = 0.7;
      } else if (p <= 0.86) {
        // Phase 3: Dual High Parabolic Arc Shots into Left & Right Baskets
        bCourtOp = 1; bVisionOp = 1;
        const aP = (p - 0.65) / 0.21;

        // Left arc (COURT)
        const lx0 = hoopLeftX * 0.60, lx1 = hoopLeftX * 0.84, lx2 = hoopLeftX;
        const y0 = 0, y1 = hoopDY - vh * 0.26, y2 = hoopDY - 32 * hoopScale;
        bCourtX = (1 - aP) * (1 - aP) * lx0 + 2 * (1 - aP) * aP * lx1 + aP * aP * lx2;
        bCourtY = (1 - aP) * (1 - aP) * y0 + 2 * (1 - aP) * aP * y1 + aP * aP * y2;
        bCourtRot = -1600 - aP * 360;
        bCourtScale = 1 - aP * 0.22;

        // Right arc (VISION)
        const rx0 = hoopRightX * 0.60, rx1 = hoopRightX * 0.84, rx2 = hoopRightX;
        bVisionX = (1 - aP) * (1 - aP) * rx0 + 2 * (1 - aP) * aP * rx1 + aP * aP * rx2;
        bVisionY = (1 - aP) * (1 - aP) * y0 + 2 * (1 - aP) * aP * y1 + aP * aP * y2;
        bVisionRot = 1600 + aP * 360;
        bVisionScale = 1 - aP * 0.22;

        shadowOp = Math.max(0, 0.7 - aP * 0.6);
      } else if (p <= 0.96) {
        // Phase 4: Simultaneous Dual Swish through Left & Right Nets!
        bCourtOp = 1; bVisionOp = 1;
        const dP = (p - 0.86) / 0.10;

        bCourtX = hoopLeftX;
        bCourtY = hoopDY + (dP * 125 - 32) * hoopScale;
        bCourtScale = 0.78 - dP * 0.08;
        bCourtRot = -1960 - dP * 160;

        bVisionX = hoopRightX;
        bVisionY = hoopDY + (dP * 125 - 32) * hoopScale;
        bVisionScale = 0.78 - dP * 0.08;
        bVisionRot = 1960 + dP * 160;

        shadowOp = 0.2 + dP * 0.5;

        // Dynamic Dual Swish Physics
        rimFlex = Math.sin(dP * Math.PI) * 3.5;
        netSwishScale = 1 + Math.sin(dP * Math.PI) * 0.38;
        netSwishY = 1 + Math.sin(dP * Math.PI) * 0.18;
      } else {
        // Phase 5: Smooth exit into content
        const fP = (p - 0.96) / 0.04;
        bCourtOp = Math.max(0, 1 - fP);
        bVisionOp = Math.max(0, 1 - fP);
        bCourtX = hoopLeftX;
        bCourtY = hoopDY + (125 - 32 + fP * 25) * hoopScale;
        bVisionX = hoopRightX;
        bVisionY = hoopDY + (125 - 32 + fP * 25) * hoopScale;
        bCourtScale = 0.70; bVisionScale = 0.70;
        shadowOp = 0;
      }

      // Apply to CSS variables
      el.style.setProperty('--cv-ball-court-op', bCourtOp);
      el.style.setProperty('--cv-ball-court-x', `${bCourtX}px`);
      el.style.setProperty('--cv-ball-court-y', `${bCourtY}px`);
      el.style.setProperty('--cv-ball-court-rot', `${bCourtRot}deg`);
      el.style.setProperty('--cv-ball-court-scale', bCourtScale);

      el.style.setProperty('--cv-ball-vision-op', bVisionOp);
      el.style.setProperty('--cv-ball-vision-x', `${bVisionX}px`);
      el.style.setProperty('--cv-ball-vision-y', `${bVisionY}px`);
      el.style.setProperty('--cv-ball-vision-rot', `${bVisionRot}deg`);
      el.style.setProperty('--cv-ball-vision-scale', bVisionScale);

      el.style.setProperty('--cv-ball-shadow-op', shadowOp);
      el.style.setProperty('--cv-rim-flex', `${rimFlex}px`);
      el.style.setProperty('--cv-net-swish-scale', netSwishScale);
      el.style.setProperty('--cv-net-swish-y', netSwishY);

      // UI fades out early
      for (const [name, value] of Object.entries(heroUiVars(p))) el.style.setProperty(name, value);
      // Out of the tab order too while invisible.
      uiRef.current.inert = isHeroUiHidden(p);
    };

    const syncMotion = () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (reducedMotion.matches) {
        if (heroRef.current) heroRef.current.style.cssText = '';
        if (uiRef.current) uiRef.current.inert = false;
        return;
      }
      window.addEventListener('scroll', onScroll, { passive: true });
      // Rim positions depend on the viewport, so re-place the balls on resize/rotation too.
      window.addEventListener('resize', onScroll);
      onScroll();
    };

    syncMotion();
    reducedMotion.addEventListener('change', syncMotion);
    return () => {
      reducedMotion.removeEventListener('change', syncMotion);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <section className="cv-hero-wrapper" ref={heroRef}>
      <div className="cv-hero-sticky">

        {/* Official NBA Court Lines SVG — 3-point arcs, key paint rectangles, free-throw circles, restricted arcs */}
        <svg className="cv-court-svg" viewBox="0 0 1920 911" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
          {/* Outer Boundary */}
          <rect className="cv-svg-line" x="80" y="60" width="1760" height="791" fill="none" stroke="rgba(255,100,54,0.35)" strokeWidth="3"/>
          {/* Half-court Division Line */}
          <line className="cv-svg-line cv-svg-dl1" x1="960" y1="60" x2="960" y2="851" stroke="rgba(255,100,54,0.35)" strokeWidth="3"/>
          {/* Center Jump Circle */}
          <circle className="cv-svg-line cv-svg-dl1" cx="960" cy="455.5" r="130" fill="none" stroke="rgba(255,100,54,0.35)" strokeWidth="3"/>
          <circle cx="960" cy="455.5" r="8" fill="rgba(255,100,54,0.5)"/>

          {/* ── LEFT HALF COURT (Official NBA Layout) ── */}
          {/* 3-Point Line: Corner straight lines + Large arc */}
          <line className="cv-svg-line cv-svg-dl2" x1="80" y1="140" x2="340" y2="140" stroke="rgba(255,100,54,0.3)" strokeWidth="3"/>
          <line className="cv-svg-line cv-svg-dl2" x1="80" y1="771" x2="340" y2="771" stroke="rgba(255,100,54,0.3)" strokeWidth="3"/>
          <path className="cv-svg-line cv-svg-dl3" d="M 340 140 A 420 420 0 0 1 340 771" fill="none" stroke="rgba(255,100,54,0.3)" strokeWidth="3"/>
          
          {/* Paint / Key Rectangle (16ft) */}
          <rect className="cv-svg-line cv-svg-dl2" x="80" y="305" width="380" height="301" fill="rgba(255,100,54,0.03)" stroke="rgba(255,100,54,0.35)" strokeWidth="3"/>
          
          {/* Free Throw Circle: Solid half (outer) + Dashed half (inner paint) */}
          <path className="cv-svg-line cv-svg-dl2" d="M 460 345.5 A 110 110 0 0 1 460 565.5" fill="none" stroke="rgba(255,100,54,0.35)" strokeWidth="3"/>
          <path className="cv-svg-line cv-svg-dl2" d="M 460 345.5 A 110 110 0 0 0 460 565.5" fill="none" stroke="rgba(255,100,54,0.22)" strokeWidth="2.5" strokeDasharray="10 8"/>
          
          {/* Restricted Area Semicircle (Mini arc directly under the rim) */}
          <path className="cv-svg-line cv-svg-dl3" d="M 140 395.5 L 195 395.5 A 60 60 0 0 1 195 515.5 L 140 515.5" fill="none" stroke="rgba(255,100,54,0.32)" strokeWidth="2.5"/>

          {/* ── RIGHT HALF COURT (Official NBA Layout) ── */}
          {/* 3-Point Line: Corner straight lines + Large arc */}
          <line className="cv-svg-line cv-svg-dl2" x1="1840" y1="140" x2="1580" y2="140" stroke="rgba(255,100,54,0.3)" strokeWidth="3"/>
          <line className="cv-svg-line cv-svg-dl2" x1="1840" y1="771" x2="1580" y2="771" stroke="rgba(255,100,54,0.3)" strokeWidth="3"/>
          <path className="cv-svg-line cv-svg-dl3" d="M 1580 140 A 420 420 0 0 0 1580 771" fill="none" stroke="rgba(255,100,54,0.3)" strokeWidth="3"/>
          
          {/* Paint / Key Rectangle (16ft) */}
          <rect className="cv-svg-line cv-svg-dl2" x="1460" y="305" width="380" height="301" fill="rgba(255,100,54,0.03)" stroke="rgba(255,100,54,0.35)" strokeWidth="3"/>
          
          {/* Free Throw Circle: Solid half (outer) + Dashed half (inner paint) */}
          <path className="cv-svg-line cv-svg-dl2" d="M 1460 345.5 A 110 110 0 0 0 1460 565.5" fill="none" stroke="rgba(255,100,54,0.35)" strokeWidth="3"/>
          <path className="cv-svg-line cv-svg-dl2" d="M 1460 345.5 A 110 110 0 0 1 1460 565.5" fill="none" stroke="rgba(255,100,54,0.22)" strokeWidth="2.5" strokeDasharray="10 8"/>
          
          {/* Restricted Area Semicircle (Mini arc directly under the rim) */}
          <path className="cv-svg-line cv-svg-dl3" d="M 1780 395.5 L 1725 395.5 A 60 60 0 0 0 1725 515.5 L 1780 515.5" fill="none" stroke="rgba(255,100,54,0.32)" strokeWidth="2.5"/>
        </svg>

        {/* Spotlight glow at center */}
        <div className="cv-court-spotlight" />

        {/* ── LEFT BASKETBALL HOOP (Left Baseline Key Box) ── */}
        <div className="cv-hoop-system cv-hoop-left cv-hoop-back">
          <div className="cv-stanchion-arm" />
          <div className="cv-stanchion-pole" />
          <div className="cv-stanchion-base" />
          <div className="cv-backboard">
            <div className="cv-backboard-glass" />
            <div className="cv-backboard-target" />
            <div className="cv-backboard-bracket" />
          </div>
          {/* Back layer of 3D Net (BEHIND the ball) */}
          <svg className="cv-net-svg cv-net-back" viewBox="0 0 100 115" xmlns="http://www.w3.org/2000/svg">
            <path d="M 12 20 Q 50 8 88 20" fill="none" stroke="#b83812" strokeWidth="4.5" />
            <path d="M 16 20 Q 25 58 35 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 28 17 Q 34 56 42 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 42 14 Q 45 55 48 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 58 14 Q 55 55 54 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 72 17 Q 66 56 60 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 84 20 Q 75 58 67 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 19 36 Q 50 28 81 36" fill="none" stroke="var(--court-net)" strokeWidth="1.2" />
            <path d="M 24 55 Q 50 48 76 55" fill="none" stroke="var(--court-net)" strokeWidth="1.2" />
            <path d="M 29 74 Q 50 68 71 74" fill="none" stroke="var(--court-net)" strokeWidth="1.2" />
          </svg>
        </div>

        {/* ── RIGHT BASKETBALL HOOP (Right Baseline Key Box) ── */}
        <div className="cv-hoop-system cv-hoop-right cv-hoop-back">
          <div className="cv-stanchion-arm" />
          <div className="cv-stanchion-pole" />
          <div className="cv-stanchion-base" />
          <div className="cv-backboard">
            <div className="cv-backboard-glass" />
            <div className="cv-backboard-target" />
            <div className="cv-backboard-bracket" />
          </div>
          <svg className="cv-net-svg cv-net-back" viewBox="0 0 100 115" xmlns="http://www.w3.org/2000/svg">
            <path d="M 12 20 Q 50 8 88 20" fill="none" stroke="#b83812" strokeWidth="4.5" />
            <path d="M 16 20 Q 25 58 35 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 28 17 Q 34 56 42 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 42 14 Q 45 55 48 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 58 14 Q 55 55 54 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 72 17 Q 66 56 60 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 84 20 Q 75 58 67 96" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 19 36 Q 50 28 81 36" fill="none" stroke="var(--court-net)" strokeWidth="1.2" />
            <path d="M 24 55 Q 50 48 76 55" fill="none" stroke="var(--court-net)" strokeWidth="1.2" />
            <path d="M 29 74 Q 50 68 71 74" fill="none" stroke="var(--court-net)" strokeWidth="1.2" />
          </svg>
        </div>

        {/* DUAL TITLE: COURT (left) + VISION (right) */}
        <div className="cv-main-title" aria-hidden="true">
          <div className="cv-word cv-word--court">
            {COURT_LETTERS.map((item) => (
              <span
                key={`c-${item.id}`}
                className="cv-letter cv-letter--orange"
                style={{ "--l-idx": item.id, "--word-dir": -1 }}
              >
                {item.char}
              </span>
            ))}
          </div>
          <span className="cv-word-space">&nbsp;</span>
          <div className="cv-word cv-word--vision">
            {VISION_LETTERS.map((item) => (
              <span
                key={`v-${item.id}`}
                className="cv-letter cv-letter--white"
                style={{ "--l-idx": item.id, "--word-dir": 1 }}
              >
                {item.char}
              </span>
            ))}
          </div>
        </div>

        {/* ORANGE BASKETBALL (COURT -> Left Net) */}
        <div className="cv-ball cv-ball--court">
          <div className="cv-ball-shadow" />
          <div className="cv-ball-inner cv-ball-inner--orange">
            <div className="cv-ball-seam cv-ball-seam--h" />
            <div className="cv-ball-seam cv-ball-seam--v" />
            <div className="cv-ball-seam cv-ball-seam--c" />
            <div className="cv-ball-specular" />
          </div>
        </div>

        {/* WHITE / ICE BASKETBALL (VISION -> Right Net) */}
        <div className="cv-ball cv-ball--vision">
          <div className="cv-ball-shadow" />
          <div className="cv-ball-inner cv-ball-inner--white">
            <div className="cv-ball-seam cv-ball-seam--h" />
            <div className="cv-ball-seam cv-ball-seam--v" />
            <div className="cv-ball-seam cv-ball-seam--c" />
            <div className="cv-ball-specular" />
          </div>
        </div>

        {/* Front Layer: LEFT HOOP (Front Rim & Net) */}
        <div className="cv-hoop-front-wrapper cv-hoop-front-left">
          <svg className="cv-net-svg cv-net-front" viewBox="0 0 100 115" xmlns="http://www.w3.org/2000/svg">
            <ellipse cx="50" cy="20" rx="38" ry="10" fill="rgba(255,100,54,0.15)" />
            <path d="M 12 20 Q 50 32 88 20" fill="none" stroke="#ff6436" strokeWidth="5" strokeLinecap="round" />
            <path d="M 12 20 Q 50 29 88 20" fill="none" stroke="#ffa385" strokeWidth="1.8" />
            <path d="M 12 21 Q 20 60 34 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 24 25 Q 30 62 41 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 37 28 Q 40 64 47 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 50 29 Q 50 65 53 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 63 28 Q 60 64 59 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 76 25 Q 70 62 65 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 88 21 Q 80 60 72 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 15 40 Q 50 50 85 40" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 21 60 Q 50 70 79 60" fill="none" stroke="var(--court-net)" strokeWidth="1.5" />
            <path d="M 28 80 Q 50 88 73 80" fill="none" stroke="var(--court-net)" strokeWidth="1.4" />
            <path d="M 34 98 Q 53 104 72 98" fill="none" stroke="var(--court-net)" strokeWidth="1.8" strokeDasharray="3 3" />
          </svg>
        </div>

        {/* Front Layer: RIGHT HOOP (Front Rim & Net) */}
        <div className="cv-hoop-front-wrapper cv-hoop-front-right">
          <svg className="cv-net-svg cv-net-front" viewBox="0 0 100 115" xmlns="http://www.w3.org/2000/svg">
            <ellipse cx="50" cy="20" rx="38" ry="10" fill="rgba(255,100,54,0.15)" />
            <path d="M 12 20 Q 50 32 88 20" fill="none" stroke="#ff6436" strokeWidth="5" strokeLinecap="round" />
            <path d="M 12 20 Q 50 29 88 20" fill="none" stroke="#ffa385" strokeWidth="1.8" />
            <path d="M 12 21 Q 20 60 34 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 24 25 Q 30 62 41 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 37 28 Q 40 64 47 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 50 29 Q 50 65 53 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 63 28 Q 60 64 59 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 76 25 Q 70 62 65 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 88 21 Q 80 60 72 98" fill="none" stroke="var(--court-net)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 15 40 Q 50 50 85 40" fill="none" stroke="var(--court-net)" strokeWidth="1.6" />
            <path d="M 21 60 Q 50 70 79 60" fill="none" stroke="var(--court-net)" strokeWidth="1.5" />
            <path d="M 28 80 Q 50 88 73 80" fill="none" stroke="var(--court-net)" strokeWidth="1.4" />
            <path d="M 34 98 Q 53 104 72 98" fill="none" stroke="var(--court-net)" strokeWidth="1.8" strokeDasharray="3 3" />
          </svg>
        </div>

        {/* Hero UI: subtitle, player search, CTA buttons */}
        <div className="cv-hero-ui" ref={uiRef}>
          {/* The page's one h1 (the COURT VISION letters above are decoration): it says what the site is. */}
          <h1 className="hero-subtitle" data-enter>NBA stats, live scores &amp; AI player predictions</h1>

          {/* The stage clips overflow and this sits near the bottom, so results open upward (Home.css). */}
          <PlayerSearch opensUp onSelect={onPlayerClick} data-enter style={enterDelay(1)} />

          {/* Enters with the search: the controls arrive together after the subtitle. */}
          <div className="hero-cta" data-enter style={enterDelay(1)}>
            <Link to="/stats" className="cta-button primary">EXPLORE STATS</Link>
            <Link to="/recommendations" className="cta-button secondary">GET RECOMMENDATIONS</Link>
            <a href="#home-games" className="hero-games-link">Today's games</a>
          </div>
        </div>

      </div>
    </section>
  );
}
