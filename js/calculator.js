/**
 * CALCORA — Safe Mathematical Expression Engine
 *
 * Implements a two-stage tokenizer + recursive descent parser without using
 * eval() or the Function constructor. Supports standard operator precedence,
 * parentheses, implicit multiplication, scientific functions, DEG/RAD angle
 * modes, IEEE 754 floating-point precision cleanup, and context-aware percentages.
 */

(function (root) {
  'use strict';

  class CalculatorError extends Error {
    constructor(message) {
      super(message);
      this.name = 'CalculatorError';
    }
  }

  const MAX_MAGNITUDE = 1e100;

  /**
   * Clean IEEE 754 binary floating-point artifacts (e.g., 0.1 + 0.2 -> 0.3).
   * @param {number} num
   * @returns {number}
   */
  function cleanFloat(num) {
    if (typeof num !== 'number' || Number.isNaN(num)) {
      throw new CalculatorError('Invalid mathematical operation');
    }
    if (!Number.isFinite(num) || Math.abs(num) > MAX_MAGNITUDE) {
      throw new CalculatorError('Result exceeds maximum limit');
    }
    if (num === 0 || Object.is(num, -0)) {
      return 0;
    }
    const cleaned = Number(num.toPrecision(14));
    return Object.is(cleaned, -0) ? 0 : cleaned;
  }

  /**
   * Format a finite numeric result for display with thousand separators
   * or compact scientific notation for extreme magnitudes.
   * @param {number} num
   * @returns {string}
   */
  function formatResult(num) {
    const value = cleanFloat(num);
    if (value === 0) return '0';

    const absVal = Math.abs(value);
    if (absVal >= 1e12 || absVal < 1e-9) {
      return value.toExponential(8).replace(/(\.\d*?[1-9])0+e/, '$1e').replace(/\.0+e/, 'e');
    }

    const raw = String(value);
    if (raw.includes('e') || raw.includes('E')) {
      return raw;
    }

    const isNegative = raw.startsWith('-');
    const unsigned = isNegative ? raw.slice(1) : raw;
    const [intPart, decPart] = unsigned.split('.');
    const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const formatted = decPart !== undefined ? `${groupedInt}.${decPart}` : groupedInt;
    return isNegative ? `-${formatted}` : formatted;
  }

/**
 * Normalize display symbols into canonical parser tokens.
 * @param {string} expr
 * @returns {string}
 */
function normalizeExpression(expr) {
  return expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/√/g, 'sqrt')
    .replace(/π/g, 'pi')
    .replace(/,/g, '')
    .trim();
}

const TokenType = Object.freeze({
  NUMBER: 'NUMBER',
  CONSTANT: 'CONSTANT',
  FUNCTION: 'FUNCTION',
  OPERATOR: 'OPERATOR',
  PERCENT: 'PERCENT',
  LPAREN: 'LPAREN',
  RPAREN: 'RPAREN',
});

const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'sqrt']);

/**
 * Tokenize a normalized mathematical expression and insert implicit multiplication.
 * @param {string} input
 * @returns {Array<{type: string, value: string|number}>}
 */
function tokenize(input) {
  const source = normalizeExpression(input);
  if (!source) {
    return [];
  }

  const rawTokens = [];
  let i = 0;

  while (i < source.length) {
    const ch = source[i];

    // Skip whitespace
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Number literal (digits, optional decimal, optional scientific exponent)
    if (/\d/.test(ch) || ch === '.') {
      let numStr = '';
      let dotCount = 0;

      while (i < source.length && (/\d/.test(source[i]) || source[i] === '.')) {
        if (source[i] === '.') {
          dotCount += 1;
          if (dotCount > 1) {
            throw new CalculatorError('Invalid decimal number');
          }
        }
        numStr += source[i];
        i += 1;
      }

      if (numStr === '.') {
        throw new CalculatorError('Invalid decimal number');
      }

      // Support scientific notation (e.g. 1.5e+12) when reusing large/small results
      if (i < source.length && (source[i] === 'e' || source[i] === 'E')) {
        let expLookahead = i + 1;
        let expStr = source[i];
        if (source[expLookahead] === '+' || source[expLookahead] === '-') {
          expStr += source[expLookahead];
          expLookahead += 1;
        }
        let expDigits = '';
        while (expLookahead < source.length && /\d/.test(source[expLookahead])) {
          expDigits += source[expLookahead];
          expLookahead += 1;
        }
        if (expDigits.length > 0) {
          numStr += expStr + expDigits;
          i = expLookahead;
        }
      }

      const parsed = Number(numStr);
      if (!Number.isFinite(parsed)) {
        throw new CalculatorError('Number exceeds supported range');
      }

      rawTokens.push({ type: TokenType.NUMBER, value: parsed });
      continue;
    }

    // Identifiers: functions (sin, cos, tan, sqrt), constants (pi), or operator (mod)
    if (/[a-zA-Z]/.test(ch)) {
      let word = '';
      while (i < source.length && /[a-zA-Z]/.test(source[i])) {
        word += source[i];
        i += 1;
      }
      const lower = word.toLowerCase();

      if (lower === 'pi') {
        rawTokens.push({ type: TokenType.CONSTANT, value: 'pi' });
      } else if (lower === 'mod') {
        rawTokens.push({ type: TokenType.OPERATOR, value: 'mod' });
      } else if (FUNCTIONS.has(lower)) {
        rawTokens.push({ type: TokenType.FUNCTION, value: lower });
      } else {
        throw new CalculatorError(`Unknown symbol "${word}"`);
      }
      continue;
    }

    // Single-character operators and delimiters
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      rawTokens.push({ type: TokenType.OPERATOR, value: ch });
      i += 1;
      continue;
    }

    if (ch === '%') {
      rawTokens.push({ type: TokenType.PERCENT, value: '%' });
      i += 1;
      continue;
    }

    if (ch === '(') {
      rawTokens.push({ type: TokenType.LPAREN, value: '(' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      rawTokens.push({ type: TokenType.RPAREN, value: ')' });
      i += 1;
      continue;
    }

    throw new CalculatorError(`Unsupported character "${ch}"`);
  }

  // Insert implicit multiplication tokens where mathematically implied
  const tokens = [];
  for (let idx = 0; idx < rawTokens.length; idx += 1) {
    const prev = tokens[tokens.length - 1];
    const curr = rawTokens[idx];

    if (prev) {
      const prevEndsValue =
        prev.type === TokenType.NUMBER ||
        prev.type === TokenType.CONSTANT ||
        prev.type === TokenType.PERCENT ||
        prev.type === TokenType.RPAREN;

      const currStartsValue =
        curr.type === TokenType.CONSTANT ||
        curr.type === TokenType.FUNCTION ||
        curr.type === TokenType.LPAREN ||
        (curr.type === TokenType.NUMBER && prev.type !== TokenType.NUMBER);

      if (prevEndsValue && currStartsValue) {
        tokens.push({ type: TokenType.OPERATOR, value: '*' });
      }
    }

    tokens.push(curr);
  }

  return tokens;
}

/**
 * Recursive Descent Parser & Evaluator.
 *
 * Precedence (lowest to highest):
 * 1. Addition / Subtraction (+, -) with context-aware percentage support
 * 2. Multiplication / Division / Modulo (*, /, mod)
 * 3. Unary negation (-)
 * 4. Exponentiation (^, right-associative)
 * 5. Postfix percentage (%)
 * 6. Primary (numbers, pi, parentheses, functions)
 */
class ExpressionParser {
  constructor(tokens, angleMode = 'DEG') {
    this.tokens = tokens;
    this.pos = 0;
    this.angleMode = angleMode;
  }

  peek() {
    return this.tokens[this.pos] || null;
  }

  consume() {
    const token = this.tokens[this.pos];
    this.pos += 1;
    return token;
  }

  parse() {
    if (this.tokens.length === 0) {
      return null;
    }

    const result = this.parseAddSub();
    const leftover = this.peek();

    if (leftover) {
      if (leftover.type === TokenType.RPAREN) {
        throw new CalculatorError('Unbalanced parentheses');
      }
      throw new CalculatorError('Invalid expression syntax');
    }

    return cleanFloat(result.value);
  }

  parseAddSub() {
    let left = this.parseMulDivMod();

    while (this.peek() && this.peek().type === TokenType.OPERATOR) {
      const op = this.peek().value;
      if (op !== '+' && op !== '-') break;
      this.consume();

      const next = this.peek();
      if (!next) {
        throw new CalculatorError('Incomplete expression');
      }
      if (next.type === TokenType.OPERATOR) {
        throw new CalculatorError('Invalid operator sequence');
      }

      const right = this.parseMulDivMod();

      // Standard calculator rule: A + B% = A + (A * B/100); A - B% = A - (A * B/100)
      const rightValue = right.isDirectPercent
        ? cleanFloat(left.value * right.value)
        : right.value;

      const combined = op === '+' ? left.value + rightValue : left.value - rightValue;
      left = { value: cleanFloat(combined), isDirectPercent: false };
    }

    return left;
  }

  parseMulDivMod() {
    let left = this.parseUnary();

    while (this.peek() && this.peek().type === TokenType.OPERATOR) {
      const op = this.peek().value;
      if (op !== '*' && op !== '/' && op !== 'mod') break;
      this.consume();

      const next = this.peek();
      if (!next) {
        throw new CalculatorError('Incomplete expression');
      }
      if (next.type === TokenType.OPERATOR && next.value !== '-') {
        throw new CalculatorError('Invalid operator sequence');
      }

      const right = this.parseUnary();

      if (op === '*') {
        left = { value: cleanFloat(left.value * right.value), isDirectPercent: false };
      } else if (op === '/') {
        if (right.value === 0) {
          throw new CalculatorError('Cannot divide by zero');
        }
        left = { value: cleanFloat(left.value / right.value), isDirectPercent: false };
      } else {
        if (right.value === 0) {
          throw new CalculatorError('Cannot modulo by zero');
        }
        left = { value: cleanFloat(left.value % right.value), isDirectPercent: false };
      }
    }

    return left;
  }

  parseUnary() {
    const token = this.peek();
    if (!token) {
      throw new CalculatorError('Incomplete expression');
    }

    if (token.type === TokenType.OPERATOR) {
      if (token.value === '-') {
        this.consume();
        const next = this.peek();
        if (!next) {
          throw new CalculatorError('Incomplete expression');
        }
        if (next.type === TokenType.OPERATOR) {
          throw new CalculatorError('Invalid operator sequence');
        }
        const operand = this.parseUnary();
        return { value: cleanFloat(-operand.value), isDirectPercent: false };
      }

      throw new CalculatorError('Invalid operator sequence');
    }

    return this.parsePower();
  }

  parsePower() {
    const base = this.parsePostfix();

    if (this.peek() && this.peek().type === TokenType.OPERATOR && this.peek().value === '^') {
      this.consume();
      const next = this.peek();
      if (!next) {
        throw new CalculatorError('Incomplete expression');
      }
      if (next.type === TokenType.OPERATOR && next.value !== '-') {
        throw new CalculatorError('Invalid operator sequence');
      }
      // Right-associative exponentiation
      const exponent = this.parseUnary();
      const result = Math.pow(base.value, exponent.value);
      if (Number.isNaN(result)) {
        throw new CalculatorError('Invalid power operation');
      }
      return { value: cleanFloat(result), isDirectPercent: false };
    }

    return base;
  }

  parsePostfix() {
    let node = this.parsePrimary();

    while (this.peek() && this.peek().type === TokenType.PERCENT) {
      this.consume();
      node = {
        value: cleanFloat(node.value / 100),
        isDirectPercent: true,
      };
    }

    return node;
  }

  parsePrimary() {
    const token = this.peek();
    if (!token) {
      throw new CalculatorError('Incomplete expression');
    }

    if (token.type === TokenType.NUMBER) {
      this.consume();
      return { value: token.value, isDirectPercent: false };
    }

    if (token.type === TokenType.CONSTANT) {
      this.consume();
      return { value: Math.PI, isDirectPercent: false };
    }

    if (token.type === TokenType.LPAREN) {
      this.consume();
      if (this.peek() && this.peek().type === TokenType.RPAREN) {
        throw new CalculatorError('Empty parentheses');
      }
      const inner = this.parseAddSub();
      const closing = this.peek();
      if (!closing || closing.type !== TokenType.RPAREN) {
        throw new CalculatorError('Unbalanced parentheses');
      }
      this.consume();
      return { value: inner.value, isDirectPercent: false };
    }

    if (token.type === TokenType.FUNCTION) {
      const fnName = this.consume().value;
      const openParen = this.peek();
      if (!openParen || openParen.type !== TokenType.LPAREN) {
        throw new CalculatorError(`Missing parentheses for ${fnName}`);
      }
      this.consume();
      if (this.peek() && this.peek().type === TokenType.RPAREN) {
        throw new CalculatorError(`Missing argument for ${fnName}`);
      }
      const arg = this.parseAddSub();
      const closeParen = this.peek();
      if (!closeParen || closeParen.type !== TokenType.RPAREN) {
        throw new CalculatorError('Unbalanced parentheses');
      }
      this.consume();

      return {
        value: this.evaluateFunction(fnName, arg.value),
        isDirectPercent: false,
      };
    }

    if (token.type === TokenType.RPAREN) {
      throw new CalculatorError('Unbalanced parentheses');
    }

    throw new CalculatorError('Invalid expression syntax');
  }

  evaluateFunction(name, arg) {
    if (name === 'sqrt') {
      if (arg < 0) {
        throw new CalculatorError('Cannot calculate square root of negative number');
      }
      return cleanFloat(Math.sqrt(arg));
    }

    const radians = this.angleMode === 'DEG' ? (arg * Math.PI) / 180 : arg;

    if (name === 'sin') {
      const val = Math.sin(radians);
      return Math.abs(val) < 1e-12 ? 0 : cleanFloat(val);
    }

    if (name === 'cos') {
      const val = Math.cos(radians);
      return Math.abs(val) < 1e-12 ? 0 : cleanFloat(val);
    }

    if (name === 'tan') {
      const cosVal = Math.cos(radians);
      if (Math.abs(cosVal) < 1e-12) {
        throw new CalculatorError('Tangent is undefined at this angle');
      }
      const val = Math.tan(radians);
      return Math.abs(val) < 1e-12 ? 0 : cleanFloat(val);
    }

    throw new CalculatorError(`Unknown function "${name}"`);
  }
}

/**
 * Evaluate a mathematical expression string safely.
 * @param {string} expression
 * @param {'DEG'|'RAD'} [angleMode='DEG']
 * @returns {{ value: number, formatted: string } | null}
 */
  function evaluateExpression(expression, angleMode = 'DEG') {
    if (typeof expression !== 'string' || !expression.trim()) {
      return null;
    }

    const tokens = tokenize(expression);
    if (tokens.length === 0) {
      return null;
    }

    const parser = new ExpressionParser(tokens, angleMode);
    const value = parser.parse();
    if (value === null) {
      return null;
    }

    return {
      value,
      formatted: formatResult(value),
    };
  }

  const api = {
    CalculatorError,
    cleanFloat,
    formatResult,
    tokenize,
    evaluateExpression,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.CalcoraCalculator = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
