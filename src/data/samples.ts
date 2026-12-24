import type { SampleProject } from '../types';

export const SAMPLE_PROJECTS: SampleProject[] = [
  {
    id: 'checkout-ts',
    name: {
      fa: 'فروشگاه آنلاین (TypeScript)',
      en: 'E-Commerce Checkout (TypeScript)',
    },
    description: {
      fa: 'بررسی سبد خرید، محاسبه تخفیف، مالیات و صدور رسید در چند فایل متصل.',
      en: 'Validates a cart, applies coupons, computes tax, and formats a receipt across 5 files.',
    },
    languageLabel: 'TypeScript',
    entryFile: 'src/orderService.ts',
    entryFunction: 'processOrder',
    defaultSampleInput: {
      fa: 'items = [{ name: "کتاب برنامه‌نویسی", price: 120, qty: 2 }, { name: "ماگ قهوه", price: 30, qty: 1 }], couponCode = "SAVE10", taxRate = 0.09',
      en: 'items = [{ name: "Clean Code Book", price: 40, qty: 2 }, { name: "Coffee Mug", price: 20, qty: 1 }], couponCode = "SAVE10", taxRate = 0.09',
    },
    files: [
      {
        id: 'src/orderService.ts',
        path: 'src/orderService.ts',
        name: 'orderService.ts',
        language: 'typescript',
        content: `import { validateCart } from './cartValidator';
import { calculateDiscount } from './pricing/discount';
import { computeTax } from './pricing/tax';
import { formatReceipt } from './utils/receipt';

export interface CartItem {
  name: string;
  price: number;
  qty: number;
}

export interface OrderSummary {
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  receiptText: string;
}

export function processOrder(
  items: CartItem[],
  couponCode: string | null,
  taxRate: number
): OrderSummary {
  const isValid = validateCart(items);
  if (!isValid) {
    throw new Error('Cart must contain at least one valid item.');
  }

  let subtotal = 0;
  for (const item of items) {
    subtotal += item.price * item.qty;
  }

  const discount = calculateDiscount(subtotal, couponCode);
  const taxableAmount = subtotal - discount;
  const tax = computeTax(taxableAmount, taxRate);
  const total = Math.round((taxableAmount + tax) * 100) / 100;

  const receiptText = formatReceipt(items, subtotal, discount, tax, total);

  return {
    subtotal,
    discount,
    tax,
    total,
    receiptText,
  };
}`,
      },
      {
        id: 'src/cartValidator.ts',
        path: 'src/cartValidator.ts',
        name: 'cartValidator.ts',
        language: 'typescript',
        content: `import type { CartItem } from './orderService';

export function validateCart(items: CartItem[]): boolean {
  if (!Array.isArray(items) || items.length === 0) {
    return false;
  }

  for (const item of items) {
    const validPrice = isPositiveNumber(item.price);
    const validQty = isPositiveNumber(item.qty);
    if (!item.name.trim() || !validPrice || !validQty) {
      return false;
    }
  }

  return true;
}

function isPositiveNumber(value: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}`,
      },
      {
        id: 'src/pricing/discount.ts',
        path: 'src/pricing/discount.ts',
        name: 'discount.ts',
        language: 'typescript',
        content: `const COUPON_RATES: Record<string, number> = {
  SAVE10: 0.1,
  WELCOME15: 0.15,
  VIP20: 0.2,
};

export function calculateDiscount(subtotal: number, couponCode: string | null): number {
  if (!couponCode) {
    return 0;
  }

  const normalized = normalizeCoupon(couponCode);
  const rate = COUPON_RATES[normalized] ?? 0;

  if (rate === 0) {
    return 0;
  }

  const rawDiscount = subtotal * rate;
  const maxAllowed = subtotal * 0.5;
  return Math.min(Math.round(rawDiscount * 100) / 100, maxAllowed);
}

function normalizeCoupon(code: string): string {
  return code.trim().toUpperCase();
}`,
      },
      {
        id: 'src/pricing/tax.ts',
        path: 'src/pricing/tax.ts',
        name: 'tax.ts',
        language: 'typescript',
        content: `export function computeTax(amount: number, taxRate: number): number {
  if (amount <= 0 || taxRate <= 0) {
    return 0;
  }

  const safeRate = Math.min(taxRate, 0.35);
  const taxValue = amount * safeRate;
  return Math.round(taxValue * 100) / 100;
}`,
      },
      {
        id: 'src/utils/receipt.ts',
        path: 'src/utils/receipt.ts',
        name: 'receipt.ts',
        language: 'typescript',
        content: `import type { CartItem } from '../orderService';

export function formatReceipt(
  items: CartItem[],
  subtotal: number,
  discount: number,
  tax: number,
  total: number
): string {
  const itemLines = items.map((item) => {
    const lineTotal = (item.price * item.qty).toFixed(2);
    return \`- \${item.name} x\${item.qty}: $\${lineTotal}\`;
  });

  return [
    'Order Receipt',
    ...itemLines,
    \`Subtotal: $\${subtotal.toFixed(2)}\`,
    \`Discount: -$\${discount.toFixed(2)}\`,
    \`Tax: $\${tax.toFixed(2)}\`,
    \`Total: $\${total.toFixed(2)}\`,
  ].join('\\n');
}`,
      },
    ],
  },
  {
    id: 'text-analyzer-py',
    name: {
      fa: 'تحلیلگر متن (Python)',
      en: 'Text Analyzer (Python)',
    },
    description: {
      fa: 'پاک‌سازی متن، شمارش کلیدواژه‌ها و امتیازدهی خوانایی در یک پایپ‌لاین پایتون.',
      en: 'Cleans raw text, counts keywords, and computes readability score across Python modules.',
    },
    languageLabel: 'Python',
    entryFile: 'main.py',
    entryFunction: 'analyze_article',
    defaultSampleInput: {
      fa: 'raw_text = "یادگیری برنامه‌نویسی ساده و لذت‌بخش است! کد تمیز خواندن را ساده می‌کند.", target_keywords = ["ساده", "کد"]',
      en: 'raw_text = "Learning programming is simple and fun! Clean code keeps systems simple.", target_keywords = ["simple", "code"]',
    },
    files: [
      {
        id: 'main.py',
        path: 'main.py',
        name: 'main.py',
        language: 'python',
        content: `from pipeline.normalize import clean_text
from pipeline.metrics import count_keywords
from pipeline.scoring import grade_readability


def analyze_article(raw_text, target_keywords):
    cleaned = clean_text(raw_text)
    words = cleaned.split()
    total_words = len(words)

    if total_words == 0:
        return {"status": "empty", "score": 0}

    keyword_hits = count_keywords(words, target_keywords)
    readability = grade_readability(raw_text, total_words)

    return {
        "total_words": total_words,
        "keyword_hits": keyword_hits,
        "readability": readability,
    }`,
      },
      {
        id: 'pipeline/normalize.py',
        path: 'pipeline/normalize.py',
        name: 'normalize.py',
        language: 'python',
        content: `def clean_text(text):
    lowered = text.lower()
    symbols = "!.,?;:"
    for char in symbols:
        lowered = lowered.replace(char, " ")
    return " ".join(lowered.split())`,
      },
      {
        id: 'pipeline/metrics.py',
        path: 'pipeline/metrics.py',
        name: 'metrics.py',
        language: 'python',
        content: `def count_keywords(words, keywords):
    hits = {}
    for target in keywords:
        normalized_target = target.lower()
        hits[normalized_target] = count_single_word(words, normalized_target)
    return hits


def count_single_word(words, target):
    total = 0
    for word in words:
        if word == target:
            total += 1
    return total`,
      },
      {
        id: 'pipeline/scoring.py',
        path: 'pipeline/scoring.py',
        name: 'scoring.py',
        language: 'python',
        content: `def grade_readability(raw_text, total_words):
    sentences = count_sentences(raw_text)
    avg_words = total_words / sentences

    if avg_words <= 10:
        return "easy"
    if avg_words <= 18:
        return "medium"
    return "advanced"


def count_sentences(raw_text):
    count = 0
    for ch in raw_text:
        if ch in ".!?":
            count += 1
    return max(count, 1)`,
      },
    ],
  },
  {
    id: 'auth-flow-js',
    name: {
      fa: 'فرآیند ورود کاربر (JavaScript)',
      en: 'Auth Login Flow (JavaScript)',
    },
    description: {
      fa: 'بررسی رمز عبور، ساخت نشست کاربری و ثبت گزارش امنیتی ورود.',
      en: 'Checks user credentials, issues a session token, and records an audit event.',
    },
    languageLabel: 'JavaScript',
    entryFile: 'auth/loginHandler.js',
    entryFunction: 'handleLogin',
    defaultSampleInput: {
      fa: 'email = "Sara@Example.com", password = "secret-password"',
      en: 'email = "Sara@Example.com", password = "secret-password"',
    },
    files: [
      {
        id: 'auth/loginHandler.js',
        path: 'auth/loginHandler.js',
        name: 'loginHandler.js',
        language: 'javascript',
        content: `import { verifyCredentials } from './credentials';
import { createSessionToken } from './tokens';
import { recordAuditEvent } from '../utils/audit';

export function handleLogin(email, password) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = verifyCredentials(normalizedEmail, password);

  if (!user) {
    recordAuditEvent(normalizedEmail, 'login_failed');
    return { ok: false, message: 'Invalid email or password' };
  }

  const session = createSessionToken(user);
  recordAuditEvent(user.email, 'login_success');

  return {
    ok: true,
    userName: user.name,
    token: session.token,
    expiresAt: session.expiresAt,
  };
}`,
      },
      {
        id: 'auth/credentials.js',
        path: 'auth/credentials.js',
        name: 'credentials.js',
        language: 'javascript',
        content: `const DEMO_USERS = [
  { id: 'u_1', name: 'Sara', email: 'sara@example.com', role: 'editor', minLen: 8 },
];

export function verifyCredentials(email, password) {
  const user = DEMO_USERS.find((entry) => entry.email === email);
  if (!user) {
    return null;
  }

  if (!isPasswordAcceptable(password, user.minLen)) {
    return null;
  }

  return user;
}

function isPasswordAcceptable(password, minLength) {
  return typeof password === 'string' && password.length >= minLength;
}`,
      },
      {
        id: 'auth/tokens.js',
        path: 'auth/tokens.js',
        name: 'tokens.js',
        language: 'javascript',
        content: `export function createSessionToken(user) {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + 3600 * 1000;
  const payload = \`\${user.id}.\${user.role}.\${issuedAt}\`;
  const signature = computeSimpleChecksum(payload);

  return {
    token: \`sess_\${payload}_\${signature}\`,
    expiresAt,
  };
}

function computeSimpleChecksum(input) {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) % 99991;
  }
  return String(hash);
}`,
      },
      {
        id: 'utils/audit.js',
        path: 'utils/audit.js',
        name: 'audit.js',
        language: 'javascript',
        content: `const AUDIT_LOG = [];

export function recordAuditEvent(actor, eventType) {
  const entry = {
    actor,
    eventType,
    recordedAt: new Date().toISOString(),
  };
  AUDIT_LOG.push(entry);
  return entry;
}`,
      },
    ],
  },
];
