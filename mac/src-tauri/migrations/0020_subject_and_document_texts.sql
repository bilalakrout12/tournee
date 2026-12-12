-- Intitulé du devis / de la facture (ex. "Maintenance de piscine Desjoyaux")
ALTER TABLE invoices ADD COLUMN subject TEXT;

-- Textes imprimés sur les PDF (activité, mentions légales, conditions...) en JSON
ALTER TABLE organizations ADD COLUMN document_texts TEXT;
