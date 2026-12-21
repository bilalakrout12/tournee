use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use super::Database;

#[derive(Debug, Serialize, Deserialize, FromRow)]
pub struct Invoice {
    pub id: String,
    #[serde(rename = "organizationId")]
    #[sqlx(rename = "organizationId")]
    pub organization_id: String,
    pub number: String,
    pub state: String,
    #[serde(rename = "clientId")]
    #[sqlx(rename = "clientId")]
    pub client_id: String,
    pub date: i64,
    #[serde(rename = "dueDate")]
    #[sqlx(rename = "dueDate")]
    pub due_date: Option<i64>,
    pub currency: String,
    #[serde(rename = "customerNotes")]
    #[sqlx(rename = "customerNotes")]
    pub customer_notes: Option<String>,
    #[serde(rename = "overdueCharge")]
    #[sqlx(rename = "overdueCharge")]
    pub overdue_charge: Option<f64>,
    pub total: i64,  // Stored as cents
    #[serde(rename = "taxTotal")]
    #[sqlx(rename = "taxTotal")]
    pub tax_total: i64,  // Stored as cents
    #[serde(rename = "subTotal")]
    #[sqlx(rename = "subTotal")]
    pub sub_total: i64,  // Stored as cents
    #[serde(rename = "createdAt")]
    #[sqlx(rename = "createdAt")]
    pub created_at: Option<String>,
    pub kind: String, // "invoice" ou "quote"
    pub subject: Option<String>,
    #[serde(rename = "quoteDetails")]
    #[sqlx(rename = "quoteDetails")]
    pub quote_details: Option<String>, // JSON
    #[serde(rename = "importKey")]
    #[sqlx(rename = "importKey")]
    pub import_key: Option<String>, // "tournée:<client>:<AAAA-MM>"

    #[serde(rename = "sourceQuoteId")]
    #[sqlx(rename = "sourceQuoteId")]
    pub source_quote_id: Option<String>,
    #[serde(rename = "paidAt")]
    #[sqlx(rename = "paidAt")]
    pub paid_at: Option<i64>, // date du paiement (ms), seulement à l'état « payée »
    // Only for joined queries
    #[serde(rename = "clientName")]
    #[sqlx(rename = "clientName")]
    pub client_name: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, FromRow)]
pub struct InvoiceLineItem {
    pub id: String,
    #[serde(rename = "invoiceId")]
    #[sqlx(rename = "invoiceId")]
    pub invoice_id: String,
    pub description: Option<String>,
    pub quantity: f64,
    #[serde(rename = "unitPrice")]
    #[sqlx(rename = "unitPrice")]
    pub unit_price: i64,  // Stored as cents
    #[serde(rename = "taxRate")]
    #[sqlx(rename = "taxRate")]
    pub tax_rate: Option<String>,
    #[serde(rename = "createdAt")]
    #[sqlx(rename = "createdAt")]
    pub created_at: Option<String>,
    #[serde(rename = "serviceId")]
    #[sqlx(rename = "serviceId")]
    pub service_id: Option<String>,
    #[serde(rename = "serviceDates")]
    #[sqlx(rename = "serviceDates")]
    pub service_dates: Option<String>, // JSON
    pub unit: Option<String>,
    pub position: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateInvoiceRequest {
    pub id: String,
    #[serde(rename = "organizationId")]
    pub organization_id: String,
    pub number: String,
    pub state: String,
    #[serde(rename = "clientId")]
    pub client_id: String,
    pub date: i64,
    #[serde(rename = "dueDate")]
    pub due_date: Option<i64>,
    pub currency: String,
    #[serde(rename = "customerNotes")]
    pub customer_notes: Option<String>,
    #[serde(rename = "overdueCharge")]
    pub overdue_charge: Option<f64>,
    pub total: i64,  // Stored as cents
    #[serde(rename = "taxTotal")]
    pub tax_total: i64,  // Stored as cents
    #[serde(rename = "subTotal")]
    pub sub_total: i64,  // Stored as cents
    #[serde(rename = "lineItems")]
    pub line_items: Vec<CreateInvoiceLineItemRequest>,
    #[serde(default = "default_kind")]
    pub kind: String,
    #[serde(rename = "sourceQuoteId", default)]
    pub source_quote_id: Option<String>,
    #[serde(default)]
    pub subject: Option<String>,
    #[serde(rename = "quoteDetails", default)]
    pub quote_details: Option<String>,
    #[serde(rename = "importKey", default)]
    pub import_key: Option<String>,
}

fn default_kind() -> String {
    "invoice".to_string()
}

#[derive(Debug, Deserialize)]
pub struct CreateInvoiceLineItemRequest {
    pub description: Option<String>,
    pub quantity: f64,
    #[serde(rename = "unitPrice")]
    pub unit_price: f64,
    #[serde(rename = "taxRate")]
    pub tax_rate: Option<String>,
    #[serde(rename = "serviceId", default)]
    pub service_id: Option<String>,
    #[serde(rename = "serviceDates", default)]
    pub service_dates: Option<String>, // JSON
    #[serde(default)]
    pub unit: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateInvoiceRequest {
    pub number: Option<String>,
    pub state: Option<String>,
    #[serde(rename = "clientId")]
    pub client_id: Option<String>,
    pub date: Option<i64>,
    #[serde(rename = "dueDate")]
    pub due_date: Option<i64>,
    pub currency: Option<String>,
    #[serde(rename = "customerNotes")]
    pub customer_notes: Option<String>,
    #[serde(rename = "overdueCharge")]
    pub overdue_charge: Option<f64>,
    pub total: Option<i64>,  // Stored as cents
    #[serde(rename = "taxTotal")]
    pub tax_total: Option<i64>,  // Stored as cents
    #[serde(rename = "subTotal")]
    pub sub_total: Option<i64>,  // Stored as cents
    #[serde(rename = "lineItems")]
    pub line_items: Option<Vec<CreateInvoiceLineItemRequest>>,
    #[serde(default)]
    pub subject: Option<String>,
    #[serde(rename = "quoteDetails", default)]
    pub quote_details: Option<String>,
}

impl Database {
    pub async fn get_invoices(&self, organization_id: &str, kind: &str) -> Result<Vec<Invoice>, sqlx::Error> {
        sqlx::query_as::<_, Invoice>(
            r#"
            SELECT
                invoices.*,
                clients.name AS clientName
            FROM
                invoices
            INNER JOIN
                clients ON invoices.clientId = clients.id
            WHERE
                invoices.organizationId = ?
                AND invoices.kind = ?
            ORDER BY
                invoices.date DESC
            "#,
        )
        .bind(organization_id)
        .bind(kind)
        .fetch_all(&self.pool)
        .await
    }

    pub async fn get_invoice(&self, invoice_id: &str) -> Result<Option<Invoice>, sqlx::Error> {
        sqlx::query_as::<_, Invoice>(
            r#"
            SELECT
                invoices.*,
                clients.name AS clientName
            FROM
                invoices
            INNER JOIN
                clients ON invoices.clientId = clients.id
            WHERE
                invoices.id = ?
            LIMIT 1
            "#,
        )
        .bind(invoice_id)
        .fetch_optional(&self.pool)
        .await
    }

    pub async fn get_invoice_line_items(&self, invoice_id: &str) -> Result<Vec<InvoiceLineItem>, sqlx::Error> {
        sqlx::query_as::<_, InvoiceLineItem>(
            r#"
            SELECT *
            FROM invoiceLineItems
            WHERE invoiceId = ?
            ORDER BY position ASC, createdAt ASC
            "#,
        )
        .bind(invoice_id)
        .fetch_all(&self.pool)
        .await
    }

    pub async fn create_invoice(&self, invoice: CreateInvoiceRequest) -> Result<Invoice, sqlx::Error> {
        let mut tx = self.pool.begin().await?;

        // Insert invoice
        sqlx::query(
            r#"
            INSERT INTO invoices (
                id, organizationId, number, state, clientId, date, dueDate, 
                currency, customerNotes, overdueCharge, total, taxTotal, subTotal,
                kind, sourceQuoteId, subject, quoteDetails, importKey
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            "#,
        )
        .bind(&invoice.id)
        .bind(&invoice.organization_id)
        .bind(&invoice.number)
        .bind(&invoice.state)
        .bind(&invoice.client_id)
        .bind(invoice.date)
        .bind(invoice.due_date)
        .bind(&invoice.currency)
        .bind(&invoice.customer_notes)
        .bind(invoice.overdue_charge)
        .bind(invoice.total)
        .bind(invoice.tax_total)
        .bind(invoice.sub_total)
        .bind(&invoice.kind)
        .bind(&invoice.source_quote_id)
        .bind(&invoice.subject)
        .bind(&invoice.quote_details)
        .bind(&invoice.import_key)
        .execute(&mut *tx)
        .await?;

        // Insert line items
        for (position, line_item) in invoice.line_items.iter().enumerate() {
            insert_line_item(&mut tx, &invoice.id, position as i64, line_item).await?;
        }

        // Increment the invoice (or quote) counter for the organization
        let counter_query = if invoice.kind == "quote" {
            "UPDATE organizations SET quote_number_counter = COALESCE(quote_number_counter, 0) + 1 WHERE id = ?"
        } else {
            "UPDATE organizations SET invoice_number_counter = invoice_number_counter + 1 WHERE id = ?"
        };
        sqlx::query(counter_query)
            .bind(&invoice.organization_id)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;

        self.get_invoice(&invoice.id).await?
            .ok_or_else(|| sqlx::Error::RowNotFound)
    }

    pub async fn update_invoice(
        &self,
        invoice_id: &str,
        updates: UpdateInvoiceRequest,
    ) -> Result<Invoice, sqlx::Error> {
        let mut tx = self.pool.begin().await?;

        // Update invoice fields (using all fields with Option checks)
        sqlx::query(
            r#"
            UPDATE invoices
            SET number = COALESCE(?, number),
                state = COALESCE(?, state),
                clientId = COALESCE(?, clientId),
                date = COALESCE(?, date),
                dueDate = COALESCE(?, dueDate),
                currency = COALESCE(?, currency),
                customerNotes = COALESCE(?, customerNotes),
                overdueCharge = COALESCE(?, overdueCharge),
                total = COALESCE(?, total),
                taxTotal = COALESCE(?, taxTotal),
                subTotal = COALESCE(?, subTotal),
                subject = COALESCE(?, subject),
                quoteDetails = COALESCE(?, quoteDetails)
            WHERE id = ?
            "#,
        )
        .bind(&updates.number)
        .bind(&updates.state)
        .bind(&updates.client_id)
        .bind(updates.date)
        .bind(updates.due_date)
        .bind(&updates.currency)
        .bind(&updates.customer_notes)
        .bind(updates.overdue_charge)
        .bind(updates.total)
        .bind(updates.tax_total)
        .bind(updates.sub_total)
        .bind(&updates.subject)
        .bind(&updates.quote_details)
        .bind(invoice_id)
        .execute(&mut *tx)
        .await?;

        // Update line items if provided
        if let Some(line_items) = updates.line_items {
            // Delete existing line items
            sqlx::query("DELETE FROM invoiceLineItems WHERE invoiceId = ?")
                .bind(invoice_id)
                .execute(&mut *tx)
                .await?;

            // Insert new line items
            for (position, line_item) in line_items.iter().enumerate() {
                insert_line_item(&mut tx, invoice_id, position as i64, line_item).await?;
            }
        }

        tx.commit().await?;

        self.get_invoice(invoice_id).await?
            .ok_or_else(|| sqlx::Error::RowNotFound)
    }

    pub async fn update_invoice_state(
        &self,
        invoice_id: &str,
        state: &str,
        paid_at: Option<i64>,
    ) -> Result<Invoice, sqlx::Error> {
        // Payée : date donnée, sinon celle déjà connue, sinon maintenant. Autre état : plus de date.
        sqlx::query(
            r#"
            UPDATE invoices
            SET state = ?1,
                paidAt = CASE WHEN ?1 = 'paid'
                    THEN COALESCE(?2, paidAt, CAST(strftime('%s', 'now') AS INTEGER) * 1000)
                    ELSE NULL END
            WHERE id = ?3
            "#,
        )
        .bind(state)
        .bind(paid_at)
        .bind(invoice_id)
        .execute(&self.pool)
        .await?;

        // Return the updated invoice
        self.get_invoice(invoice_id).await?
            .ok_or_else(|| sqlx::Error::RowNotFound)
    }

    pub async fn delete_invoice(&self, invoice_id: &str) -> Result<bool, sqlx::Error> {
        let mut tx = self.pool.begin().await?;

        // Delete line items first (foreign key constraint)
        sqlx::query("DELETE FROM invoiceLineItems WHERE invoiceId = ?")
            .bind(invoice_id)
            .execute(&mut *tx)
            .await?;

        // Delete invoice
        let result = sqlx::query("DELETE FROM invoices WHERE id = ?")
            .bind(invoice_id)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;

        Ok(result.rows_affected() > 0)
    }
}

async fn insert_line_item(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    invoice_id: &str,
    position: i64,
    line_item: &CreateInvoiceLineItemRequest,
) -> Result<(), sqlx::Error> {
    let line_item_id = nanoid::nanoid!();
    sqlx::query(
        r#"
        INSERT INTO invoiceLineItems (
            id, invoiceId, description, quantity, unitPrice, taxRate,
            serviceId, serviceDates, unit, position
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        "#,
    )
    .bind(&line_item_id)
    .bind(invoice_id)
    .bind(&line_item.description)
    .bind(line_item.quantity)
    .bind(line_item.unit_price)
    .bind(&line_item.tax_rate)
    .bind(&line_item.service_id)
    .bind(&line_item.service_dates)
    .bind(&line_item.unit)
    .bind(position)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use crate::db::Database;

    /// Vraie base, avec toutes les migrations
    #[tokio::test]
    async fn payment_date_follows_state() {
        let file = std::env::temp_dir().join(format!("tournee-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&file);
        let db = Database::new(&format!("sqlite:{}", file.display())).await.unwrap();
        for sql in [
            "INSERT INTO organizations (id, name) VALUES ('o', 'Org')",
            "INSERT INTO clients (id, organizationId, name) VALUES ('c', 'o', 'Client')",
            "INSERT INTO invoices (id, organizationId, number, state, clientId, date, currency, total, taxTotal, subTotal) VALUES ('i', 'o', '1', 'sent', 'c', 1, 'EUR', 100, 0, 100)",
        ] {
            sqlx::query(sql).execute(&db.pool).await.unwrap();
        }
        let paid = db.update_invoice_state("i", "paid", Some(5)).await.unwrap();
        assert_eq!((paid.state.as_str(), paid.paid_at), ("paid", Some(5)));
        // Sans date : celle déjà connue est gardée
        assert_eq!(db.update_invoice_state("i", "paid", None).await.unwrap().paid_at, Some(5));
        assert_eq!(db.update_invoice_state("i", "sent", None).await.unwrap().paid_at, None);
        // Nouveau paiement sans date : maintenant
        assert!(db.update_invoice_state("i", "paid", None).await.unwrap().paid_at.unwrap() > 1_700_000_000_000);
        drop(db);
        let _ = std::fs::remove_file(&file);
    }
}
