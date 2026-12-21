-- Date réelle du paiement (millisecondes) : le chiffre d'affaires encaissé se compte à cette date.
-- Les factures déjà payées restent sans date, à compléter dans Encaissements.
ALTER TABLE invoices ADD COLUMN paidAt INTEGER;
