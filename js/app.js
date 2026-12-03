/**
 * CALCORA — UI & Interaction Controller
 *
 * Connects the safe expression engine (CalcoraCalculator) and persistent
 * history store (CalcoraHistory) to the DOM, keyboard shortcuts, theme switcher,
 * scientific mode, and responsive history drawer.
 */
(function (root) {
  'use strict';

  const { evaluateExpression, formatResult, cleanFloat, CalculatorError } =
    root.CalcoraCalculator;
  const { HistoryManager } = root.CalcoraHistory;

  const THEME_KEY = 'calcora_theme_v1';
  const ANGLE_KEY = 'calcora_angle_v1';
  const SCI_KEY = 'calcora_sci_v1';

  const BINARY_SPACING_OPS = {
    '+': ' + ',
    '-': ' − ',
    '*': ' × ',
    '/': ' ÷ ',
    mod: ' mod ',
  };

  const TRAILING_SPACED_OPS = [' + ', ' − ', ' × ', ' ÷ ', ' mod '];
  const TRAILING_FUNCTIONS = ['sqrt(', 'sin(', 'cos(', 'tan('];

  class CalcoraApp {
    constructor() {
      this.history = new HistoryManager();

      this.expression = '';
      this.lastResultRaw = '';
      this.lastResultFormatted = '';
      this.justEvaluated = false;
      this.errorMessage = '';

      this.theme = this._readStorage(THEME_KEY, 'dark');
      this.angleMode = this._readStorage(ANGLE_KEY, 'DEG');
      this.scientificOpen = this._readStorage(SCI_KEY, 'false') === 'true';
      this.toastTimer = null;

      this._cacheElements();
      this._applyTheme(this.theme, false);
      this._applyAngleMode(this.angleMode, false);
      this._applyScientificMode(this.scientificOpen, false);
      this._bindEvents();
      this._renderHistory();
      this._renderDisplay();
    }

    _readStorage(key, fallback) {
      try {
        const val = root.localStorage ? root.localStorage.getItem(key) : null;
        return val !== null ? val : fallback;
      } catch (_err) {
        return fallback;
      }
    }

    _writeStorage(key, value) {
      try {
        if (root.localStorage) {
          root.localStorage.setItem(key, String(value));
        }
      } catch (_err) {
        // Ignore storage errors in restricted environments
      }
    }

    _cacheElements() {
      this.htmlEl = document.documentElement;
      this.calculatorCard = document.getElementById('calculator-card');
      this.scientificPanel = document.getElementById('scientific-panel');
      this.scientificToggleBtn = document.getElementById('scientific-toggle');
      this.angleToggleBtn = document.getElementById('angle-toggle');
      this.angleBadge = document.getElementById('angle-badge');
      this.themeToggleBtn = document.getElementById('theme-toggle');
      this.shortcutsBtn = document.getElementById('shortcuts-toggle');
      this.copyBtn = document.getElementById('copy-result-btn');

      this.expressionEl = document.getElementById('display-expression');
      this.resultEl = document.getElementById('display-result');
      this.errorEl = document.getElementById('display-error');

      this.keypadEl = document.getElementById('keypad');
      this.scientificKeypadEl = document.getElementById('scientific-panel');

      this.historyPanel = document.getElementById('history-panel');
      this.historyBackdrop = document.getElementById('history-backdrop');
      this.historyToggleBtn = document.getElementById('history-toggle');
      this.historyCloseBtn = document.getElementById('history-close');
      this.historyCountEl = document.getElementById('history-count');
      this.historyListEl = document.getElementById('history-list');
      this.historyEmptyEl = document.getElementById('history-empty');
      this.clearHistoryBtn = document.getElementById('clear-history-btn');

      this.shortcutsModal = document.getElementById('shortcuts-modal');
      this.shortcutsCloseBtn = document.getElementById('shortcuts-close');
      this.toastEl = document.getElementById('toast');
    }

    _bindEvents() {
      // Keypad button clicks (main + scientific)
      const handlePadClick = (event) => {
        const btn = event.target.closest('button[data-action]');
        if (!btn) return;
        this._handleButtonAction(btn.dataset.action, btn.dataset.value || '');
      };

      this.keypadEl.addEventListener('click', handlePadClick);
      this.scientificKeypadEl.addEventListener('click', handlePadClick);

      // Header & toolbar controls
      this.themeToggleBtn.addEventListener('click', () => {
        this._applyTheme(this.theme === 'dark' ? 'light' : 'dark', true);
      });

      this.scientificToggleBtn.addEventListener('click', () => {
        this._applyScientificMode(!this.scientificOpen, true);
      });

      this.angleToggleBtn.addEventListener('click', () => {
        this._applyAngleMode(this.angleMode === 'DEG' ? 'RAD' : 'DEG', true);
        this._renderDisplay();
      });

      this.copyBtn.addEventListener('click', () => this.copyCurrentResult());

      // History drawer & controls
      this.historyToggleBtn.addEventListener('click', () => this._openHistoryDrawer());
      this.historyCloseBtn.addEventListener('click', () => this._closeHistoryDrawer());
      this.historyBackdrop.addEventListener('click', () => this._closeHistoryDrawer());

      this.clearHistoryBtn.addEventListener('click', () => {
        this.history.clear();
        this._renderHistory();
        this._showToast('History cleared');
      });

      this.historyListEl.addEventListener('click', (event) => {
        const deleteBtn = event.target.closest('[data-delete-id]');
        if (deleteBtn) {
          event.stopPropagation();
          this.history.remove(deleteBtn.dataset.deleteId);
          this._renderHistory();
          return;
        }

        const itemBtn = event.target.closest('[data-reuse-result]');
        if (itemBtn) {
          this._reuseHistoryResult(itemBtn.dataset.reuseResult);
        }
      });

      // Shortcuts modal
      this.shortcutsBtn.addEventListener('click', () => this._openShortcutsModal());
      this.shortcutsCloseBtn.addEventListener('click', () => this._closeShortcutsModal());
      this.shortcutsModal.addEventListener('click', (event) => {
        if (event.target === this.shortcutsModal) {
          this._closeShortcutsModal();
        }
      });

      // Global keyboard support
      document.addEventListener('keydown', (event) => this._handleKeydown(event));
    }

    _applyTheme(theme, persist) {
      this.theme = theme === 'light' ? 'light' : 'dark';
      this.htmlEl.setAttribute('data-theme', this.theme);
      this.themeToggleBtn.setAttribute(
        'aria-label',
        this.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
      );
      this.themeToggleBtn.setAttribute('aria-pressed', String(this.theme === 'light'));
      if (persist) {
        this._writeStorage(THEME_KEY, this.theme);
      }
    }

    _applyAngleMode(mode, persist) {
      this.angleMode = mode === 'RAD' ? 'RAD' : 'DEG';
      this.angleBadge.textContent = this.angleMode;
      this.angleToggleBtn.textContent = this.angleMode;
      this.angleToggleBtn.setAttribute(
        'aria-label',
        `Angle mode: ${this.angleMode === 'DEG' ? 'Degrees' : 'Radians'}. Click to switch.`
      );
      if (persist) {
        this._writeStorage(ANGLE_KEY, this.angleMode);
      }
    }

    _applyScientificMode(isOpen, persist) {
      this.scientificOpen = Boolean(isOpen);
      this.calculatorCard.classList.toggle('is-scientific', this.scientificOpen);
      this.scientificPanel.setAttribute('aria-hidden', String(!this.scientificOpen));
      this.scientificToggleBtn.setAttribute('aria-expanded', String(this.scientificOpen));
      this.scientificToggleBtn.classList.toggle('is-active', this.scientificOpen);
      if (persist) {
        this._writeStorage(SCI_KEY, String(this.scientificOpen));
      }
    }

    _openHistoryDrawer() {
      this.historyPanel.classList.add('is-open');
      this.historyBackdrop.classList.add('is-visible');
      this.historyToggleBtn.setAttribute('aria-expanded', 'true');
    }

    _closeHistoryDrawer() {
      this.historyPanel.classList.remove('is-open');
      this.historyBackdrop.classList.remove('is-visible');
      this.historyToggleBtn.setAttribute('aria-expanded', 'false');
    }

    _openShortcutsModal() {
      this.shortcutsModal.hidden = false;
      this.shortcutsCloseBtn.focus();
    }

    _closeShortcutsModal() {
      this.shortcutsModal.hidden = true;
      this.shortcutsBtn.focus();
    }

    _handleButtonAction(action, value) {
      this.errorMessage = '';

      switch (action) {
        case 'digit':
          this._appendDigit(value);
          break;
        case 'decimal':
          this._appendDecimal();
          break;
        case 'operator':
          this._appendOperator(value);
          break;
        case 'paren':
          this._appendParen(value);
          break;
        case 'percent':
          this._appendPercent();
          break;
        case 'negate':
          this._toggleSign();
          break;
        case 'clear':
          this._clearAll();
          break;
        case 'backspace':
          this._backspace();
          break;
        case 'equals':
          this._evaluateAndCommit();
          return;
        case 'constant':
          this._appendConstant(value);
          break;
        case 'function':
          this._appendFunction(value);
          break;
        case 'power':
          this._appendPower();
          break;
        case 'square':
          this._appendSquare();
          break;
        case 'reciprocal':
          this._applyReciprocal();
          return;
        default:
          break;
      }

      this._renderDisplay();
    }

    _endsWithSpacedOperator(expr = this.expression) {
      return TRAILING_SPACED_OPS.find((op) => expr.endsWith(op)) || null;
    }

    _endsWithAnyOperator(expr = this.expression) {
      if (expr.endsWith('^')) return '^';
      return this._endsWithSpacedOperator(expr);
    }

    _canAppendPostfix(expr = this.expression) {
      if (!expr) return false;
      if (this._endsWithAnyOperator(expr)) return false;
      if (expr.endsWith('(') || expr.endsWith('-')) return false;
      return true;
    }

    _appendDigit(digit) {
      if (this.justEvaluated) {
        this.expression = digit;
        this.justEvaluated = false;
        return;
      }
      this.expression += digit;
    }

    _appendDecimal() {
      if (this.justEvaluated) {
        this.expression = '0.';
        this.justEvaluated = false;
        return;
      }

      // Inspect current trailing number segment to prevent multiple decimals (e.g. 1.2.3)
      const trailingSegment = this.expression.split(/[\s+\-×÷^()]/).pop() || '';
      if (trailingSegment.includes('.')) {
        return;
      }

      if (
        !this.expression ||
        this._endsWithAnyOperator() ||
        this.expression.endsWith('(') ||
        this.expression.endsWith('-') ||
        this.expression.endsWith('π') ||
        this.expression.endsWith('%') ||
        this.expression.endsWith(')')
      ) {
        this.expression += '0.';
      } else {
        this.expression += '.';
      }
    }

    _appendOperator(opKey) {
      const formattedOp = BINARY_SPACING_OPS[opKey];
      if (!formattedOp) return;

      if (this.justEvaluated) {
        this.expression = `${this.lastResultRaw}${formattedOp}`;
        this.justEvaluated = false;
        return;
      }

      // Allow unary minus at start or right after '('
      if (opKey === '-' && (!this.expression || this.expression.endsWith('('))) {
        this.expression += '-';
        return;
      }

      if (!this.expression || this.expression.endsWith('(') || this.expression.endsWith('-')) {
        return;
      }

      const trailingOp = this._endsWithAnyOperator();
      if (trailingOp) {
        this.expression =
          this.expression.slice(0, this.expression.length - trailingOp.length) + formattedOp;
        return;
      }

      this.expression += formattedOp;
    }

    _appendParen(paren) {
      if (this.justEvaluated) {
        if (paren === '(') {
          this.expression = '(';
          this.justEvaluated = false;
        }
        return;
      }

      if (paren === '(') {
        this.expression += '(';
        return;
      }

      // Prevent unmatched closing parenthesis beyond open count
      const openCount = (this.expression.match(/\(/g) || []).length;
      const closeCount = (this.expression.match(/\)/g) || []).length;
      if (openCount <= closeCount) return;
      if (this._endsWithAnyOperator() || this.expression.endsWith('(')) return;

      this.expression += ')';
    }

    _appendPercent() {
      if (this.justEvaluated) {
        this.expression = `${this.lastResultRaw}%`;
        this.justEvaluated = false;
        return;
      }
      if (!this._canAppendPostfix()) return;
      this.expression += '%';
    }

    _appendConstant(symbol) {
      if (this.justEvaluated) {
        this.expression = symbol;
        this.justEvaluated = false;
        return;
      }
      this.expression += symbol;
    }

    _appendFunction(fnName) {
      const prefix = `${fnName}(`;
      if (this.justEvaluated) {
        // Wrap prior result inside the scientific function for fast chaining
        this.expression = `${prefix}${this.lastResultRaw})`;
        this.justEvaluated = false;
        return;
      }
      this.expression += prefix;
    }

    _appendPower() {
      if (this.justEvaluated) {
        const base =
          this.lastResultRaw.startsWith('-') ? `(${this.lastResultRaw})` : this.lastResultRaw;
        this.expression = `${base}^`;
        this.justEvaluated = false;
        return;
      }

      const trailingOp = this._endsWithAnyOperator();
      if (trailingOp) {
        this.expression =
          this.expression.slice(0, this.expression.length - trailingOp.length) + '^';
        return;
      }

      if (!this._canAppendPostfix()) return;
      this.expression += '^';
    }

    _appendSquare() {
      if (this.justEvaluated) {
        const base =
          this.lastResultRaw.startsWith('-') ? `(${this.lastResultRaw})` : this.lastResultRaw;
        this.expression = `${base}^2`;
        this.justEvaluated = false;
        return;
      }

      if (!this._canAppendPostfix()) return;
      this.expression += '^2';
    }

    _applyReciprocal() {
      if (this.justEvaluated) {
        const wrapped =
          this.lastResultRaw.startsWith('-') ? `(${this.lastResultRaw})` : this.lastResultRaw;
        this.expression = `1 ÷ ${wrapped}`;
        this.justEvaluated = false;
        this._evaluateAndCommit();
        return;
      }

      if (!this.expression || this._endsWithAnyOperator() || this.expression.endsWith('(')) {
        this.expression += '1 ÷ (';
        this._renderDisplay();
        return;
      }

      // Wrap trailing number if present
      const match = this.expression.match(/(\d+\.?\d*|π)$/);
      if (match) {
        const token = match[1];
        const prefix = this.expression.slice(0, this.expression.length - token.length);
        this.expression = `${prefix}1 ÷ ${token}`;
      } else {
        this.expression = `1 ÷ (${this.expression})`;
      }
      this._renderDisplay();
    }

    _toggleSign() {
      if (this.justEvaluated && this.lastResultRaw) {
        const numeric = Number(this.lastResultRaw);
        if (Number.isFinite(numeric)) {
          const negated = cleanFloat(-numeric);
          this.expression = String(negated);
          this.justEvaluated = false;
          return;
        }
      }

      if (!this.expression) {
        this.expression = '-';
        return;
      }

      if (this.expression === '-') {
        this.expression = '';
        return;
      }

      // Toggle wrapped negative number at end: (-12.5) -> 12.5
      const wrappedMatch = this.expression.match(/\(-(\d*\.?\d+)\)$/);
      if (wrappedMatch) {
        this.expression =
          this.expression.slice(0, this.expression.length - wrappedMatch[0].length) +
          wrappedMatch[1];
        return;
      }

      // Toggle leading negative number: -12.5 -> 12.5
      const leadingNegMatch = this.expression.match(/^-(\d*\.?\d+)$/);
      if (leadingNegMatch) {
        this.expression = leadingNegMatch[1];
        return;
      }

      // Toggle trailing unsigned number
      const trailingNumMatch = this.expression.match(/(\d*\.?\d+)$/);
      if (trailingNumMatch) {
        const num = trailingNumMatch[1];
        const prefix = this.expression.slice(0, this.expression.length - num.length);
        if (prefix === '' || prefix.endsWith('(')) {
          this.expression = `${prefix}-${num}`;
        } else {
          this.expression = `${prefix}(-${num})`;
        }
        return;
      }

      if (this._endsWithAnyOperator()) {
        this.expression += '(-';
      }
    }

    _clearAll() {
      this.expression = '';
      this.lastResultRaw = '';
      this.lastResultFormatted = '';
      this.justEvaluated = false;
      this.errorMessage = '';
    }

    _backspace() {
      if (this.justEvaluated) {
        this.justEvaluated = false;
      }

      if (!this.expression) return;

      for (const fn of TRAILING_FUNCTIONS) {
        if (this.expression.endsWith(fn)) {
          this.expression = this.expression.slice(0, -fn.length);
          return;
        }
      }

      const trailingOp = this._endsWithSpacedOperator();
      if (trailingOp) {
        this.expression = this.expression.slice(0, -trailingOp.length);
        return;
      }

      this.expression = this.expression.slice(0, -1);
    }

    _evaluateAndCommit() {
      if (!this.expression.trim()) {
        this.errorMessage = '';
        this._renderDisplay();
        return;
      }

      try {
        const result = evaluateExpression(this.expression, this.angleMode);
        if (!result) return;

        this.lastResultRaw = String(result.value);
        this.lastResultFormatted = result.formatted;
        this.justEvaluated = true;
        this.errorMessage = '';

        this.history.add({
          expression: this.expression,
          formattedResult: result.formatted,
          rawResult: String(result.value),
          angleMode: this.angleMode,
        });

        this._renderHistory();
      } catch (err) {
        this.errorMessage =
          err instanceof CalculatorError ? err.message : 'Invalid mathematical expression';
        this.justEvaluated = false;
      }

      this._renderDisplay();
    }

    _reuseHistoryResult(rawValue) {
      if (!rawValue) return;
      this.errorMessage = '';

      if (this.justEvaluated || !this.expression) {
        this.expression = rawValue;
        this.justEvaluated = false;
      } else if (this._endsWithAnyOperator() || this.expression.endsWith('(')) {
        this.expression += rawValue.startsWith('-') ? `(${rawValue})` : rawValue;
      } else {
        this.expression = rawValue;
      }

      this._renderDisplay();
      this._closeHistoryDrawer();
    }

    _getLivePreview() {
      if (!this.expression.trim()) return { preview: '', domainError: '' };

      try {
        const result = evaluateExpression(this.expression, this.angleMode);
        if (!result) return { preview: '', domainError: '' };
        return { preview: result.formatted, domainError: '' };
      } catch (err) {
        if (err instanceof CalculatorError) {
          const msg = err.message;
          const isDomainError =
            msg.includes('divide by zero') ||
            msg.includes('modulo by zero') ||
            msg.includes('negative number') ||
            msg.includes('Tangent is undefined') ||
            msg.includes('maximum limit');
          if (isDomainError) {
            return { preview: '', domainError: msg };
          }
        }
        return { preview: '', domainError: '' };
      }
    }

    _renderDisplay() {
      this.calculatorCard.classList.toggle('has-error', Boolean(this.errorMessage));

      if (this.errorMessage) {
        this.expressionEl.textContent = this.expression || '0';
        this.expressionEl.className = 'display-expression is-primary';
        this.resultEl.textContent = '';
        this.resultEl.className = 'display-result';
        this.errorEl.textContent = this.errorMessage;
        this.errorEl.hidden = false;
        this.copyBtn.disabled = !this.lastResultRaw;
        return;
      }

      this.errorEl.hidden = true;
      this.errorEl.textContent = '';

      if (this.justEvaluated) {
        this.expressionEl.textContent = `${this.expression} =`;
        this.expressionEl.className = 'display-expression is-secondary';
        this.resultEl.textContent = this.lastResultFormatted;
        this.resultEl.className = 'display-result is-hero';
        this.copyBtn.disabled = false;
        return;
      }

      this.expressionEl.textContent = this.expression || '0';
      this.expressionEl.className = this.expression
        ? 'display-expression is-primary'
        : 'display-expression is-primary is-placeholder';

      const { preview, domainError } = this._getLivePreview();

      if (domainError) {
        this.resultEl.textContent = domainError;
        this.resultEl.className = 'display-result is-preview-error';
        this.copyBtn.disabled = true;
      } else if (preview && this._hasOperationOrSymbol(this.expression)) {
        this.resultEl.textContent = `= ${preview}`;
        this.resultEl.className = 'display-result is-preview';
        this.copyBtn.disabled = false;
        this.lastResultRaw = preview.replace(/,/g, '');
      } else {
        this.resultEl.textContent = '';
        this.resultEl.className = 'display-result';
        this.copyBtn.disabled = !this.expression;
        if (preview) {
          this.lastResultRaw = preview.replace(/,/g, '');
        } else if (!this.expression) {
          this.lastResultRaw = '';
        }
      }
    }

    _hasOperationOrSymbol(expr) {
      return /[+\-−×÷*/^%π()]|mod|sin|cos|tan|sqrt/.test(expr);
    }

    _renderHistory() {
      const items = this.history.getAll();
      this.historyCountEl.textContent = String(items.length);
      this.clearHistoryBtn.disabled = items.length === 0;
      this.historyEmptyEl.hidden = items.length > 0;

      // Clear existing item nodes safely
      this.historyListEl.innerHTML = '';

      const fragment = document.createDocumentFragment();
      for (const item of items) {
        const li = document.createElement('li');
        li.className = 'history-item';

        const reuseBtn = document.createElement('button');
        reuseBtn.type = 'button';
        reuseBtn.className = 'history-item-main';
        reuseBtn.dataset.reuseResult = item.rawResult;
        reuseBtn.setAttribute(
          'aria-label',
          `Reuse result ${item.formattedResult} from ${item.expression}`
        );

        const exprSpan = document.createElement('span');
        exprSpan.className = 'history-expr';
        exprSpan.textContent = `${item.expression} =`;

        const resRow = document.createElement('span');
        resRow.className = 'history-res-row';

        const resSpan = document.createElement('span');
        resSpan.className = 'history-res';
        resSpan.textContent = item.formattedResult;

        resRow.appendChild(resSpan);
        if (/\b(sin|cos|tan)\b/.test(item.expression)) {
          const modeTag = document.createElement('span');
          modeTag.className = 'history-angle-tag';
          modeTag.textContent = item.angleMode;
          resRow.appendChild(modeTag);
        }

        reuseBtn.appendChild(exprSpan);
        reuseBtn.appendChild(resRow);

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'history-delete-btn';
        deleteBtn.dataset.deleteId = item.id;
        deleteBtn.setAttribute('aria-label', `Delete calculation ${item.expression}`);
        deleteBtn.innerHTML =
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';

        li.appendChild(reuseBtn);
        li.appendChild(deleteBtn);
        fragment.appendChild(li);
      }

      this.historyListEl.appendChild(fragment);
    }

    async copyCurrentResult() {
      const valueToCopy = this.justEvaluated
        ? this.lastResultRaw
        : this._getLivePreview().preview.replace(/,/g, '') || this.expression;

      if (!valueToCopy) return;

      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(valueToCopy);
        } else {
          this._fallbackCopy(valueToCopy);
        }
        this._showToast(`Copied "${valueToCopy}" to clipboard`);
      } catch (_err) {
        this._fallbackCopy(valueToCopy);
        this._showToast(`Copied "${valueToCopy}" to clipboard`);
      }
    }

    _fallbackCopy(text) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }

    _showToast(message) {
      this.toastEl.textContent = message;
      this.toastEl.classList.add('is-visible');
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => {
        this.toastEl.classList.remove('is-visible');
      }, 2200);
    }

    _highlightKey(keyIdentifier) {
      if (!keyIdentifier) return;
      const btn = document.querySelector(`[data-key="${CSS.escape(keyIdentifier)}"]`);
      if (!btn) return;
      btn.classList.add('is-key-active');
      clearTimeout(btn._keyTimer);
      btn._keyTimer = setTimeout(() => {
        btn.classList.remove('is-key-active');
      }, 140);
    }

    _handleKeydown(event) {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
          const selection = window.getSelection ? window.getSelection().toString() : '';
          if (!selection) {
            event.preventDefault();
            this.copyCurrentResult();
          }
        }
        return;
      }

      // Handle Escape for overlays first, then calculator AC
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!this.shortcutsModal.hidden) {
          this._closeShortcutsModal();
          return;
        }
        if (this.historyPanel.classList.contains('is-open')) {
          this._closeHistoryDrawer();
          return;
        }
        this._highlightKey('Escape');
        this._handleButtonAction('clear');
        return;
      }

      if (!this.shortcutsModal.hidden) {
        return;
      }

      const key = event.key;

      if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        this._highlightKey(key);
        this._handleButtonAction('digit', key);
        return;
      }

      if (key === '.') {
        event.preventDefault();
        this._highlightKey('.');
        this._handleButtonAction('decimal');
        return;
      }

      if (key === '+' || key === '-' || key === '*' || key === '/') {
        event.preventDefault();
        this._highlightKey(key);
        this._handleButtonAction('operator', key);
        return;
      }

      if (key === '(' || key === ')') {
        event.preventDefault();
        this._highlightKey(key);
        this._handleButtonAction('paren', key);
        return;
      }

      if (key === '%') {
        event.preventDefault();
        this._highlightKey('%');
        this._handleButtonAction('percent');
        return;
      }

      if (key === '^') {
        event.preventDefault();
        this._highlightKey('^');
        this._handleButtonAction('power');
        return;
      }

      if (key === 'Enter' || key === '=') {
        // Allow Enter to activate focused header/history buttons naturally when focused outside keypad
        const activeTag = document.activeElement;
        if (
          key === 'Enter' &&
          activeTag &&
          activeTag.tagName === 'BUTTON' &&
          !activeTag.closest('#keypad') &&
          !activeTag.closest('#scientific-panel')
        ) {
          return;
        }
        event.preventDefault();
        this._highlightKey('Enter');
        this._handleButtonAction('equals');
        return;
      }

      if (key === 'Backspace') {
        event.preventDefault();
        this._highlightKey('Backspace');
        this._handleButtonAction('backspace');
        return;
      }

      if (key === 'Delete') {
        event.preventDefault();
        this._highlightKey('Escape');
        this._handleButtonAction('clear');
        return;
      }

      if (key === '?') {
        event.preventDefault();
        this._openShortcutsModal();
      }
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    root.calcoraApp = new CalcoraApp();
  });
})(window);
