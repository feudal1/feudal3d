/** 尺寸输入里的算式。支持 + − * / 和括号，例如 60/2、(80+20)/2。算不出时返回 null。 */
export function evalDimExpr(raw: string): number | null {
  const s = raw
    .trim()
    .replace(/／/g, "/")
    .replace(/÷/g, "/")
    .replace(/×/g, "*")
    .replace(/−/g, "-")
    .replace(/\s+/g, "");
  if (!s) return null;
  let i = 0;
  const peek = () => s[i] ?? "";
  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === "+" || peek() === "-") {
      const op = s[i++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };
  const parseTerm = (): number | null => {
    let left = parseUnary();
    if (left === null) return null;
    while (peek() === "*" || peek() === "/") {
      const op = s[i++];
      const right = parseUnary();
      if (right === null) return null;
      if (op === "/" && right === 0) return null;
      left = op === "*" ? left * right : left / right;
    }
    return left;
  };
  const parseUnary = (): number | null => {
    if (peek() === "+") {
      i++;
      return parseUnary();
    }
    if (peek() === "-") {
      i++;
      const v = parseUnary();
      return v === null ? null : -v;
    }
    return parsePrimary();
  };
  const parsePrimary = (): number | null => {
    if (peek() === "(") {
      i++;
      const v = parseExpr();
      if (v === null || peek() !== ")") return null;
      i++;
      return v;
    }
    const start = i;
    if (peek() === ".") {
      i++;
      if (!/\d/.test(peek())) return null;
      while (/\d/.test(peek())) i++;
    } else if (/\d/.test(peek())) {
      while (/\d/.test(peek())) i++;
      if (peek() === ".") {
        i++;
        while (/\d/.test(peek())) i++;
      }
    } else return null;
    const n = Number(s.slice(start, i));
    return Number.isFinite(n) ? n : null;
  };
  const result = parseExpr();
  if (result === null || i !== s.length || !Number.isFinite(result)) return null;
  return result;
}

/** 物理键盘过滤：只留数字、小数点、运算符和括号。 */
export function sanitizeDimExpr(raw: string): string {
  return raw.replace(/[^\d.+\-−*/×÷／()\s]/g, "");
}

const OP: Record<string, string> = {
  "+": "+",
  "-": "-",
  "−": "-",
  "*": "*",
  "×": "*",
  "/": "/",
  "÷": "/",
  "／": "/",
};

/** 虚拟键盘一键。fresh 为真时数字替换预填值，运算符接在预填值后面（60 再按 ÷ 得到 60/）。 */
export function applyDimKey(cur: string, key: string, fresh: boolean): { text: string; fresh: boolean } {
  if (key === "C") return { text: "", fresh: false };
  if (key === "⌫") return { text: cur.slice(0, -1), fresh: false };
  if (key === "±") {
    if (cur === "" || cur === "0") return { text: cur, fresh };
    return { text: cur.startsWith("-") ? cur.slice(1) : "-" + cur, fresh };
  }
  const op = OP[key];
  if (op) {
    if (fresh) {
      if (cur === "" || cur === "-") return { text: op === "-" ? "-" : cur, fresh: false };
      return { text: cur + op, fresh: false };
    }
    if (cur === "" || cur === "-") return { text: op === "-" ? "-" : cur, fresh: false };
    if (/[+\-*/]$/.test(cur)) {
      if (op === "-" && /[*/]$/.test(cur)) return { text: cur + "-", fresh: false };
      return { text: cur.slice(0, -1) + op, fresh: false };
    }
    return { text: cur + op, fresh: false };
  }
  if (key === ".") {
    if (fresh) return { text: "0.", fresh: false };
    const tail = cur.match(/(\d*\.?\d*)$/)?.[1] ?? "";
    if (tail.includes(".")) return { text: cur, fresh: false };
    if (cur === "" || /[+\-*/(]$/.test(cur)) return { text: cur + "0.", fresh: false };
    return { text: cur + ".", fresh: false };
  }
  if (/^\d$/.test(key)) {
    if (fresh) return { text: key, fresh: false };
    if (cur === "" || cur === "0") return { text: key, fresh: false };
    if (cur === "-0") return { text: "-" + key, fresh: false };
    return { text: cur + key, fresh: false };
  }
  return { text: cur, fresh };
}
