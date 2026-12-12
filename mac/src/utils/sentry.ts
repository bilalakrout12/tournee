import * as Sentry from "@sentry/react";
import { getVersion } from "@tauri-apps/api/app";

// Initialize Sentry
export const initSentry = async () => {
  // Check if Sentry should be enabled
  // Version perso : aucun rapport d'erreur n'est envoyé au développeur d'Upcount
  const isEnabled = false;

  // Get the app version
  let appVersion = "unknown";
  try {
    appVersion = await getVersion();
  } catch (error) {
    console.warn("Failed to get app version:", error);
  }

  Sentry.init({
    dsn: "https://6dc2200c78474838a13d3fbaa2b8d139@o87060.ingest.us.sentry.io/1223243",
    environment: import.meta.env.MODE,
    release: appVersion,
    enabled: isEnabled,
    // Removed feedbackIntegration since we're using a custom modal
    beforeSend(event) {
      // Show crash report dialog for exceptions when enabled
      if (event.exception && event.event_id && isEnabled) {
        Sentry.showReportDialog({ eventId: event.event_id });
      }
      return event;
    },
  });
};

// Export Sentry for use in components
export { Sentry };
