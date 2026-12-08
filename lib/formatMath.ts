const SUBSCRIPT_MAP: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
  "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  a: "ₐ", e: "ₑ", h: "ₕ", i: "ᵢ", j: "ⱼ", k: "ₖ",
  l: "ₗ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ", r: "ᵣ",
  s: "ₛ", t: "ₜ", u: "ᵤ", v: "ᵥ", x: "ₓ",
  "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎",
};

const SUPERSCRIPT_MAP: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  n: "ⁿ", i: "ⁱ", "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾",
};

const COMMON_FRACTIONS: Record<string, string> = {
  "1/2": "½", "1/3": "⅓", "2/3": "⅔", "1/4": "¼", "3/4": "¾",
  "1/5": "⅕", "2/5": "⅖", "3/5": "⅗", "4/5": "⅘",
  "1/8": "⅛", "3/8": "⅜", "5/8": "⅝", "7/8": "⅞",
};

const LATEX_SYMBOLS: Record<string, string> = {
  "\\sum": "Σ",
  "\\Sigma": "Σ",
  "\\Delta": "Δ",
  "\\delta": "δ",
  "\\mu": "μ",
  "\\theta": "θ",
  "\\alpha": "α",
  "\\beta": "β",
  "\\gamma": "γ",
  "\\lambda": "λ",
  "\\omega": "ω",
  "\\Omega": "Ω",
  "\\rho": "ρ",
  "\\sigma": "σ",
  "\\tau": "τ",
  "\\phi": "φ",
  "\\pi": "π",
  "\\infty": "∞",
  "\\circ": "°",
  "\\times": "×",
  "\\cdot": "·",
  "\\div": "÷",
  "\\pm": "±",
  "\\mp": "∓",
  "\\leq": "≤",
  "\\le": "≤",
  "\\geq": "≥",
  "\\ge": "≥",
  "\\neq": "≠",
  "\\ne": "≠",
  "\\approx": "≈",
  "\\equiv": "≡",
  "\\propto": "∝",
  "\\rightarrow": "→",
  "\\to": "→",
  "\\leftarrow": "←",
  "\\Rightarrow": "⇒",
  "\\Leftrightarrow": "⇔",
};

function toSubscript(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  // หากมีตัวอักษรไทยหรือคำยาวที่ไม่มีตัวยก/ตัวห้อยใน Unicode ให้คงรูปอ่านง่าย เช่น m(รวม)
  const chars = Array.from(trimmed);
  const allConvertible = chars.every((ch) => ch in SUBSCRIPT_MAP || ch === "," || ch === " ");
  if (allConvertible) {
    return chars.map((ch) => SUBSCRIPT_MAP[ch] ?? ch).join("");
  }
  return `(${trimmed})`;
}

function toSuperscript(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const chars = Array.from(trimmed);
  const allConvertible = chars.every((ch) => ch in SUPERSCRIPT_MAP);
  if (allConvertible) {
    return chars.map((ch) => SUPERSCRIPT_MAP[ch] ?? ch).join("");
  }
  return `^${trimmed}`;
}

function needsParens(expr: string): boolean {
  const t = expr.trim();
  if (t.length <= 1) return false;
  if (t.startsWith("(") && t.endsWith(")")) return false;
  return /[+\-\s]/.test(t);
}

export function cleanLatexMath(text: string): string {
  if (!text) return "";
  let out = text
    // ตัดตัวคั่น LaTeX ($...$, $$...$$, \(...\), \[...\]) โดยคงราคาเงิน เช่น $50 ไว้
    .replace(/\$\$([^$]+)\$\$/g, "$1")
    .replace(/\$(?!\s*\d+(?:[.,]\d+)?(?:[\s,.;:!?)]|บาท|$))([^$\n]+)\$/g, "$1")
    .replace(/\\\[|\\\]|\\\(|\\\)/g, "")
    // คำสั่งข้อความและฟังก์ชันมาตรฐาน (ใส่ lookahead กันตัด \left/\right ออกจาก \leftarrow/\rightarrow)
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\(?:left|right|big|Big|quad|qquad)(?![A-Za-z])/g, "")
    .replace(/\\[,;!]/g, "");

  // แปลง \sqrt ก่อน \frac (สูงสุด 3 รอบ) เพื่อรองรับรูปซ้อนเช่น \frac{\sqrt{2}}{2}
  for (let pass = 0; pass < 3; pass++) {
    const next = out
      .replace(/\\sqrt\s*\{([^{}]+)\}/g, "√($1)")
      .replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, (_m, num: string, den: string) => {
        const n = num.trim();
        const d = den.trim();
        const plain = `${n}/${d}`;
        if (COMMON_FRACTIONS[plain]) return COMMON_FRACTIONS[plain];
        return `${needsParens(n) ? `(${n})` : n}/${needsParens(d) ? `(${d})` : d}`;
      })
      .replace(/\\frac\s*([0-9])\s*([0-9])/g, (_m, num: string, den: string) => {
        const f = `${num}/${den}`;
        return COMMON_FRACTIONS[f] || f;
      });
    if (next === out) break;
    out = next;
  }

  out = out
    .replace(/\\sqrt\s*/g, "√")
    .replace(/\\(sin|cos|tan|cot|sec|csc|log|ln)\b/g, "$1")
    .replace(/(\d)(sin|cos|tan)\b/gi, "$1 $2");

  // สัญลักษณ์กรีกและเครื่องหมายคณิตศาสตร์
  out = out.replace(
    /\\(sum|Sigma|Delta|delta|mu|theta|alpha|beta|gamma|lambda|omega|Omega|rho|sigma|tau|phi|pi|infty|circ|times|cdot|div|pm|mp|leq|le|geq|ge|neq|ne|approx|equiv|propto|rightarrow|to|leftarrow|Rightarrow|Leftrightarrow)\b/g,
    (match) => LATEX_SYMBOLS[match] || match,
  );

  out = out
    .replace(/\\Σ/g, "Σ")
    .replace(/\\Δ/g, "Δ")
    .replace(/\bmu_?s\b/g, "μₛ")
    .replace(/\bmu_?k\b/g, "μₖ")
    .replace(/\^\s*°/g, "°")
    // ตัวห้อย _{...} หรือ _x (เฉพาะตัวแปรเดี่ยว ไม่ทำลาย snake_case เช่น user_id)
    .replace(/(?<![A-Za-z0-9_])([A-Za-zμΣΔθ])\s*_\{([^{}]+)\}/g, (_m, base: string, sub: string) => base + toSubscript(sub))
    .replace(/(?<![A-Za-z0-9_])([A-Za-zμΣΔθ])_([0-9a-zA-Z])(?![A-Za-z0-9_])/g, (_m, base: string, sub: string) => base + toSubscript(sub))
    // ตัวยก ^{...} หรือ ^-2 / ^10
    .replace(/\^\{([^{}]+)\}/g, (_m, sup: string) => toSuperscript(sup))
    .replace(/\^(-?[0-9]+|n)(?![A-Za-z0-9])/g, (_m, sup: string) => toSuperscript(sup))
    .replace(/(?:\bSigma|Σ)\s*F\b/g, "ΣF")
    .replace(/\bSigma\s+(?=[A-Za-zτΔθ](?![A-Za-z]))/g, "Σ")
    .replace(/\bDelta\s*([tvxpsEVTP])\b/g, "Δ$1")
    // แปลง * เป็น × เฉพาะนิพจน์คูณที่มีช่องว่างรอบ * หรือระหว่างตัวเลข (ไม่ทำลาย *italic*)
    .replace(/(\d|\))\s+\*\s+(\d|\()/g, "$1 × $2");

  return out;
}
