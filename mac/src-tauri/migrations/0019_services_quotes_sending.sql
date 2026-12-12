-- Catalogue de prestations (entretien complet, mise en route, hivernage...)
CREATE TABLE services (
  id TEXT(21) PRIMARY KEY NOT NULL,
  organizationId TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  unit TEXT,
  unitPrice INTEGER NOT NULL DEFAULT 0, -- en centimes
  taxRate TEXT,
  usesCalendar INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organizationId) REFERENCES organizations(id) ON DELETE CASCADE
);
CREATE INDEX idx_services_organizationId ON services(organizationId);

-- Tarif spécifique d'une prestation pour un client donné
CREATE TABLE clientServicePrices (
  clientId TEXT NOT NULL,
  serviceId TEXT NOT NULL,
  unitPrice INTEGER NOT NULL, -- en centimes
  PRIMARY KEY (clientId, serviceId),
  FOREIGN KEY (clientId) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (serviceId) REFERENCES services(id) ON DELETE CASCADE
);

-- Civilité du client (M., Mme...) pour les messages d'envoi
ALTER TABLE clients ADD COLUMN civility TEXT;

-- Devis : stockés dans la même table que les factures
ALTER TABLE invoices ADD COLUMN kind TEXT NOT NULL DEFAULT 'invoice';
ALTER TABLE invoices ADD COLUMN sourceQuoteId TEXT;
CREATE INDEX idx_invoices_kind ON invoices(kind);

-- Lignes : prestation d'origine, jours de passage, unité et ordre d'affichage
ALTER TABLE invoiceLineItems ADD COLUMN serviceId TEXT;
ALTER TABLE invoiceLineItems ADD COLUMN serviceDates TEXT; -- JSON ["2026-09-02", ...]
ALTER TABLE invoiceLineItems ADD COLUMN unit TEXT;
ALTER TABLE invoiceLineItems ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

-- Numérotation des devis, apparence du PDF, modèles de messages
ALTER TABLE organizations ADD COLUMN quote_number_format TEXT DEFAULT 'DEV-{year}-{number}';
ALTER TABLE organizations ADD COLUMN quote_number_counter INTEGER DEFAULT 0;
ALTER TABLE organizations ADD COLUMN pdf_appearance TEXT;
ALTER TABLE organizations ADD COLUMN message_templates TEXT;
