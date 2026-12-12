-- Import des fichiers de l'app Tournée
-- Clé "client + mois" : empêche d'importer deux fois le même mois pour un client
ALTER TABLE invoices ADD COLUMN importKey TEXT;
CREATE INDEX idx_invoices_importKey ON invoices(importKey);
