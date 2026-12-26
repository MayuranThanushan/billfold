// Append new migrations to the end; never edit one that has shipped.
// Statements are split on ";", so do not put semicolons inside strings.
export const migrations = [
  `
  CREATE TABLE companies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    settings jsonb NOT NULL DEFAULT '{}',
    next_invoice int NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    name text NOT NULL,
    email text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    role text NOT NULL CHECK (role IN ('owner', 'cashier')),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );
  CREATE TABLE products (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    name text NOT NULL,
    sku text,
    barcode text,
    category text NOT NULL DEFAULT '',
    unit text NOT NULL DEFAULT 'pcs',
    price numeric NOT NULL DEFAULT 0,
    cost numeric NOT NULL DEFAULT 0,
    tax_rate numeric,
    track_stock boolean NOT NULL DEFAULT true,
    stock numeric NOT NULL DEFAULT 0,
    low_stock numeric NOT NULL DEFAULT 0,
    archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX products_barcode ON products (company_id, barcode) WHERE NOT archived;
  CREATE UNIQUE INDEX products_sku ON products (company_id, sku) WHERE NOT archived;
  CREATE TABLE customers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    name text NOT NULL,
    phone text NOT NULL DEFAULT '',
    email text NOT NULL DEFAULT '',
    address text NOT NULL DEFAULT '',
    tax_no text NOT NULL DEFAULT '',
    archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX customers_company ON customers (company_id);
  CREATE TABLE invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    number text NOT NULL,
    client_key uuid NOT NULL,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
    customer_id uuid REFERENCES customers(id),
    customer jsonb,
    currency text NOT NULL,
    decimals int NOT NULL,
    tax_label text NOT NULL,
    tax_inclusive boolean NOT NULL,
    tax_lines jsonb NOT NULL,
    subtotal numeric NOT NULL,
    discount numeric NOT NULL,
    discount_pct numeric,
    tax numeric NOT NULL,
    shipping numeric NOT NULL,
    total numeric NOT NULL,
    paid numeric NOT NULL DEFAULT 0,
    tendered numeric NOT NULL DEFAULT 0,
    due_at timestamptz,
    note text NOT NULL DEFAULT '',
    user_id uuid REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, number),
    UNIQUE (company_id, client_key)
  );
  CREATE INDEX invoices_recent ON invoices (company_id, created_at DESC);
  CREATE INDEX invoices_customer ON invoices (customer_id);
  CREATE TABLE invoice_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    position int NOT NULL,
    product_id uuid REFERENCES products(id),
    name text NOT NULL,
    sku text,
    unit text NOT NULL DEFAULT '',
    qty numeric NOT NULL,
    unit_price numeric NOT NULL,
    cost numeric NOT NULL DEFAULT 0,
    discount_pct numeric NOT NULL DEFAULT 0,
    tax_rate numeric NOT NULL DEFAULT 0,
    total numeric NOT NULL,
    revenue numeric NOT NULL
  );
  CREATE INDEX invoice_items_invoice ON invoice_items (invoice_id);
  CREATE TABLE payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    method text NOT NULL,
    amount numeric NOT NULL,
    user_id uuid REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX payments_invoice ON payments (invoice_id);
  CREATE INDEX payments_company ON payments (company_id, created_at);
  CREATE TABLE stock_moves (
    id bigserial PRIMARY KEY,
    company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    delta numeric NOT NULL,
    balance numeric NOT NULL,
    reason text NOT NULL,
    note text NOT NULL DEFAULT '',
    invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
    user_id uuid REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX stock_moves_product ON stock_moves (product_id, id DESC)
  `,
  `
  ALTER TABLE invoices ADD COLUMN returned numeric NOT NULL DEFAULT 0;
  CREATE TABLE returns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    client_key uuid NOT NULL,
    value numeric NOT NULL,
    revenue numeric NOT NULL,
    refund numeric NOT NULL,
    method text,
    restocked boolean NOT NULL,
    note text NOT NULL DEFAULT '',
    user_id uuid REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, client_key)
  );
  CREATE INDEX returns_invoice ON returns (invoice_id);
  CREATE INDEX returns_company ON returns (company_id, created_at);
  CREATE TABLE return_items (
    return_id uuid NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
    item_id uuid NOT NULL REFERENCES invoice_items(id) ON DELETE CASCADE,
    qty numeric NOT NULL,
    value numeric NOT NULL,
    revenue numeric NOT NULL,
    PRIMARY KEY (return_id, item_id)
  );
  CREATE INDEX return_items_item ON return_items (item_id);
  UPDATE companies SET settings = settings || '{"accent": "#ffd21e"}'::jsonb WHERE settings->>'accent' = '#1f5b43'
  `,
];
