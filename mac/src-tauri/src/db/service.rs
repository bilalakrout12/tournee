use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use super::Database;

/// Prestation du catalogue (ex. "Entretien complet", prix au passage)
#[derive(Debug, Serialize, Deserialize, FromRow)]
pub struct Service {
    pub id: String,
    #[serde(rename = "organizationId")]
    #[sqlx(rename = "organizationId")]
    pub organization_id: String,
    pub name: String,
    pub description: Option<String>,
    pub unit: Option<String>,
    #[serde(rename = "unitPrice")]
    #[sqlx(rename = "unitPrice")]
    pub unit_price: i64, // en centimes
    #[serde(rename = "taxRate")]
    #[sqlx(rename = "taxRate")]
    pub tax_rate: Option<String>,
    #[serde(rename = "usesCalendar")]
    #[sqlx(rename = "usesCalendar")]
    pub uses_calendar: i64, // 0 ou 1
    #[serde(rename = "createdAt")]
    #[sqlx(rename = "createdAt")]
    pub created_at: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SaveServiceRequest {
    pub id: Option<String>,
    #[serde(rename = "organizationId")]
    pub organization_id: String,
    pub name: String,
    pub description: Option<String>,
    pub unit: Option<String>,
    #[serde(rename = "unitPrice")]
    pub unit_price: i64, // en centimes
    #[serde(rename = "taxRate")]
    pub tax_rate: Option<String>,
    #[serde(rename = "usesCalendar")]
    pub uses_calendar: bool,
}

/// Tarif d'une prestation pour un client précis
#[derive(Debug, Serialize, Deserialize, FromRow)]
pub struct ClientServicePrice {
    #[serde(rename = "clientId")]
    #[sqlx(rename = "clientId")]
    pub client_id: String,
    #[serde(rename = "serviceId")]
    #[sqlx(rename = "serviceId")]
    pub service_id: String,
    #[serde(rename = "unitPrice")]
    #[sqlx(rename = "unitPrice")]
    pub unit_price: i64, // en centimes
}

#[derive(Debug, Deserialize)]
pub struct ClientServicePriceInput {
    #[serde(rename = "serviceId")]
    pub service_id: String,
    #[serde(rename = "unitPrice")]
    pub unit_price: i64, // en centimes
}

impl Database {
    pub async fn get_services(&self, organization_id: &str) -> Result<Vec<Service>, sqlx::Error> {
        sqlx::query_as::<_, Service>(
            "SELECT * FROM services WHERE organizationId = ? ORDER BY name COLLATE NOCASE ASC",
        )
        .bind(organization_id)
        .fetch_all(&self.pool)
        .await
    }

    pub async fn get_service(&self, service_id: &str) -> Result<Option<Service>, sqlx::Error> {
        sqlx::query_as::<_, Service>("SELECT * FROM services WHERE id = ? LIMIT 1")
            .bind(service_id)
            .fetch_optional(&self.pool)
            .await
    }

    /// Crée la prestation si `id` est vide, sinon la met à jour
    pub async fn save_service(&self, service: SaveServiceRequest) -> Result<Service, sqlx::Error> {
        let id = match service.id.as_deref() {
            Some(existing) if !existing.is_empty() => existing.to_string(),
            _ => nanoid::nanoid!(),
        };
        let uses_calendar: i64 = if service.uses_calendar { 1 } else { 0 };

        sqlx::query(
            r#"
            INSERT INTO services (id, organizationId, name, description, unit, unitPrice, taxRate, usesCalendar)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                unit = excluded.unit,
                unitPrice = excluded.unitPrice,
                taxRate = excluded.taxRate,
                usesCalendar = excluded.usesCalendar
            "#,
        )
        .bind(&id)
        .bind(&service.organization_id)
        .bind(&service.name)
        .bind(&service.description)
        .bind(&service.unit)
        .bind(service.unit_price)
        .bind(&service.tax_rate)
        .bind(uses_calendar)
        .execute(&self.pool)
        .await?;

        self.get_service(&id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn delete_service(&self, service_id: &str) -> Result<bool, sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM clientServicePrices WHERE serviceId = ?")
            .bind(service_id)
            .execute(&mut *tx)
            .await?;
        let result = sqlx::query("DELETE FROM services WHERE id = ?")
            .bind(service_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(result.rows_affected() > 0)
    }

    /// Tous les tarifs spécifiques des clients d'une organisation
    pub async fn get_client_service_prices(
        &self,
        organization_id: &str,
    ) -> Result<Vec<ClientServicePrice>, sqlx::Error> {
        sqlx::query_as::<_, ClientServicePrice>(
            r#"
            SELECT csp.clientId, csp.serviceId, csp.unitPrice
            FROM clientServicePrices csp
            INNER JOIN clients c ON c.id = csp.clientId
            WHERE c.organizationId = ?
            "#,
        )
        .bind(organization_id)
        .fetch_all(&self.pool)
        .await
    }

    /// Remplace l'ensemble des tarifs spécifiques d'un client
    pub async fn set_client_service_prices(
        &self,
        client_id: &str,
        prices: Vec<ClientServicePriceInput>,
    ) -> Result<bool, sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM clientServicePrices WHERE clientId = ?")
            .bind(client_id)
            .execute(&mut *tx)
            .await?;
        for price in &prices {
            sqlx::query(
                "INSERT INTO clientServicePrices (clientId, serviceId, unitPrice) VALUES (?, ?, ?)",
            )
            .bind(client_id)
            .bind(&price.service_id)
            .bind(price.unit_price)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(true)
    }
}
