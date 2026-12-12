# Upcount Perso – ta version modifiée d'Upcount

## Ce qui a été ajouté

| Fonction | Où la trouver |
|---|---|
| Catalogue de prestations (prix par défaut, unité, TVA, calendrier) | Réglages > Prestations |
| Tarif différent par client + civilité (M., Mme…) | Fiche client |
| Menu déroulant « Choisir une prestation » sur chaque ligne | Facture / devis |
| Calendrier des jours de passage : quantité, total et dates écrites sur la facture | Bouton « Jours » de la ligne |
| Bouton **Envoyer** : Mail, WhatsApp ou SMS, message pré-rempli modifiable | Bas de la facture / du devis |
| Modèles des messages d'envoi | Réglages > Messages d'envoi |
| Police, taille et couleurs du PDF, import d'une police .ttf/.otf, aperçu en direct | Réglages > Apparence |
| Devis : numérotation séparée, « Valable jusqu'au », cadre « Bon pour accord », transformation en facture | Menu Devis, Réglages > Invoice |

Changements de fond :
- identifiant propre (`com.bilal.upcount`) : l'app officielle et cette version ne partagent pas la même base ;
- plus de mise à jour automatique (elle écraserait les modifications) ;
- plus d'envoi de rapports d'erreur au développeur d'Upcount (Sentry désactivé) ;
- interface en français par défaut.

## Construire l'app sur le Mac

```bash
# 1. Outils (une seule fois)
xcode-select --install
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
# Node.js LTS depuis nodejs.org, puis :
npm install -g pnpm

# 2. Dépendances et vérification du code
cd upcount
pnpm install
pnpm type-check

# 3. Tester sans installer
pnpm tauri dev

# 4. Fabriquer l'app
pnpm tauri build
# -> src-tauri/target/release/bundle/macos/Upcount Perso.app (à glisser dans Applications)
```

## Récupérer tes factures existantes

Avant le premier lancement d'Upcount Perso, avec l'app officielle fermée :

```bash
ls ~/Library/Application\ Support/ | grep -i upcount   # repérer le dossier de l'app officielle
mkdir -p ~/Library/Application\ Support/com.bilal.upcount
cp ~/Library/Application\ Support/<dossier-officiel>/sqlite.db ~/Library/Application\ Support/com.bilal.upcount/
```

Au démarrage, la base est mise à jour automatiquement (migration 0019). L'original n'est pas touché.

## Premier envoi

macOS demande l'autorisation qu'Upcount Perso pilote Mail (ou Messages) : accepte.
Si tu as refusé par erreur : Réglages Système > Confidentialité et sécurité > Automatisation.

- **SMS** : nécessite le transfert de SMS activé sur l'iPhone (Réglages > Messages > Transfert de SMS).
- **WhatsApp** : nécessite l'app WhatsApp pour Mac. Le PDF est copié, il suffit de le coller (⌘V) dans la conversation.
