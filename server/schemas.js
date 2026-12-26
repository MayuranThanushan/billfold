import { z } from 'zod';

const text = (max) => z.string().trim().max(max);
const money = z.number().min(0).max(1e12);
const percent = z.number().min(0).max(100);
const code = text(64).nullish().transform((v) => v || null);
const isValid = (fn) => (v) => {
  try {
    fn(v);
    return true;
  } catch {
    return false;
  }
};

const name = text(120).min(1, 'Name is required');
const email = z.email('Enter a valid email address').max(200).transform((v) => v.toLowerCase());
const password = z.string().min(8, 'Use at least 8 characters for the password').max(200);
const timezone = z.string().refine(
  isValid((v) => new Intl.DateTimeFormat('en', { timeZone: v })),
  'Unknown time zone',
);

// Every field has a default, so adding a setting later needs no migration.
export const settings = z.object({
  address: text(400).default(''),
  phone: text(60).default(''),
  email: text(200).default(''),
  website: text(200).default(''),
  taxNo: text(60).default(''),
  logo: z
    .string()
    .max(700_000, 'Logo is too large')
    .regex(/^(data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+)?$/, 'Logo must be a PNG or JPEG')
    .default(''),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i).default('#ffd21e'),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code')
    .default('LKR'),
  locale: z
    .string()
    .refine(isValid((v) => new Intl.NumberFormat(v)), 'Unknown number format')
    .default('en-LK'),
  timezone: timezone.default('Asia/Colombo'),
  taxLabel: text(20).default('VAT'),
  taxRate: percent.default(18),
  taxInclusive: z.boolean().default(false),
  invoiceTitle: text(40).min(1).default('Invoice'),
  invoicePrefix: text(12).default('INV-'),
  invoiceDigits: z.number().int().min(1).max(10).default(5),
  paper: z.enum(['a4', 'a5', 'letter', '80mm', '58mm']).default('a4'),
  footer: text(300).default('Thank you for your business.'),
  terms: text(1000).default(''),
  showSku: z.boolean().default(true),
  showCashier: z.boolean().default(true),
  paymentMethods: z.array(text(30).min(1)).min(1, 'Keep at least one payment method').max(12)
    .default(['Cash', 'Card', 'Bank transfer']),
  units: z.array(text(20).min(1)).min(1, 'Keep at least one unit').max(30)
    .default(['pcs', 'kg', 'g', 'l', 'm', 'box', 'hour']),
  dueDays: z.number().int().min(0).max(365).default(30),
  allowNegativeStock: z.boolean().default(false),
  staffCanDiscount: z.boolean().default(true),
  staffCanRefund: z.boolean().default(false),
});

export const settingsUpdate = z.object({
  name,
  nextInvoice: z.number().int().min(1).max(2_000_000_000),
  settings,
});

export const signup = z.object({ company: name, name, email, password, timezone: timezone.optional() });
export const login = z.object({ email, password: z.string().max(200) });
export const passwordChange = z.object({ current: z.string().max(200), next: password });

const role = z.enum(['owner', 'cashier']);
export const userCreate = z.object({ name, email, password, role });
export const userUpdate = z.object({
  name,
  role,
  active: z.boolean(),
  password: password.optional(),
});

export const product = z.object({
  name: text(200).min(1, 'Name is required'),
  sku: code,
  barcode: code,
  category: text(80).default(''),
  unit: text(20).default('pcs'),
  price: money,
  cost: money.default(0),
  taxRate: percent.nullable().default(null),
  trackStock: z.boolean().default(true),
  lowStock: z.number().min(0).max(1e9).default(0),
  stock: z.number().min(-1e9).max(1e9).optional(),
});
export const productImport = z.object({ rows: z.array(product).min(1).max(2000) });

export const stockMove = z.object({
  delta: z.number().min(-1e9).max(1e9).refine((v) => v !== 0, 'Enter a quantity other than zero'),
  reason: z.enum(['purchase', 'return', 'damage', 'count']),
  note: text(200).default(''),
});

export const customer = z.object({
  name: text(200).min(1, 'Name is required'),
  phone: text(60).default(''),
  email: text(200).default(''),
  address: text(400).default(''),
  taxNo: text(60).default(''),
});

const method = text(30).min(1);
export const sale = z.object({
  clientKey: z.uuid(),
  customerId: z.uuid().nullable().default(null),
  items: z
    .array(
      z.object({
        productId: z.uuid().nullable().default(null),
        name: text(200).min(1),
        qty: z.number().positive('Quantity must be more than zero').max(1e9),
        unitPrice: money,
        discountPct: percent.default(0),
        taxRate: percent.optional(),
      }),
    )
    .min(1, 'Add at least one item')
    .max(500),
  discount: z
    .object({ type: z.enum(['percent', 'amount']), value: money })
    .refine((d) => d.type !== 'percent' || d.value <= 100, 'Discount cannot be more than 100%')
    .default({ type: 'percent', value: 0 }),
  shipping: money.default(0),
  payment: z.object({ method, amount: money }).nullable().default(null),
  // What the screen showed. Guards against charging a different amount.
  expectedTotal: money,
  note: text(500).default(''),
});
export const returned = z.object({
  clientKey: z.uuid(),
  items: z
    .array(z.object({ itemId: z.uuid(), qty: z.number().positive().max(1e9) }))
    .min(1, 'Choose at least one item to return')
    .max(500)
    .refine((v) => new Set(v.map((i) => i.itemId)).size === v.length, 'Each item can be listed once'),
  method,
  restock: z.boolean(),
  note: text(200).default(''),
});
export const payment = z.object({ method, amount: money.positive('Enter an amount') });

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');
export const range = z.object({ from: day, to: day });
export const invoiceQuery = z.object({
  q: text(100).default(''),
  status: z.enum(['all', 'paid', 'due', 'void']).default('all'),
  customerId: z.uuid().optional(),
  offset: z.coerce.number().int().min(0).default(0),
});
