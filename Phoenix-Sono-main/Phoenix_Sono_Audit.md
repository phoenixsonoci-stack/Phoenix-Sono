# Phoenix Sono — Audit de l’espace privé

**Périmètre** · Archive Phoenix-Sono-main(1).zip et parcours de gestion. Les constats sur les chiffres portent sur les données intégrées à l’ancienne archive. La base Firebase en service et ses règles d’accès restent à vérifier.

| Parcours | Constat sur l’ancienne version | Correction livrée |
|---|---|---|
| Aperçu | Le total facturé par mois était affiché comme une entrée de caisse. Plusieurs écrans utilisaient des calculs différents. | L’aperçu utilise le journal des paiements, les autres entrées, les dépenses, les prêts et les remboursements. Le mois est calculé sur la date de chaque mouvement. Le rapport Excel reprend ces valeurs et leurs journaux. |
| Locations | La création déclenchait une facture à zéro. Créer ensuite une facture pouvait aussi créer une deuxième location. | Une location saisie avec son montant convenu crée sa facture liée. Le premier versement est facultatif et sa date réelle est demandée. Une facture indépendante peut aussi être créée ou liée à une location existante sans facture. |
| Clients | Les noms et les identifiants étaient difficiles à rapprocher. Il était possible de supprimer un client référencé. | Le registre est trié par nom. Le site signale les doublons détectés et protège les fiches liées à une location, à une facture ou à un devis. Dans Excel, l’identifiant permet de lever les ambiguïtés de nom ou de téléphone. |
| Factures | L’état « Payé » pouvait coexister avec un solde positif. Le numéro d’impression était calculé en extrayant des chiffres de la clé technique. | Les nouvelles références suivent une série FAC-00001, FAC-00002, etc. Les montants reçus et le statut se calculent d’après les versements. Les dossiers anciens avec encaissement sans journal sont signalés « À vérifier ». |
| Dépenses | Le financement par un prêt n’était pas proposé. Un achat de matériel écrivait dans l’inventaire puis dans les dépenses séparément. | Le formulaire accepte « Prêt reçu ». Un achat saisi avec son matériel écrit la dépense et l’inventaire ensemble. L’annulation conserve la dépense dans les données et la retire des totaux. Le matériel associé est vérifié séparément en cas d’annulation. |
| Prêts | Le module était difficile à consulter et l’aperçu principal ne reprenait pas les remboursements. | Chaque prêt indique le montant reçu, les remboursements datés, la dette restante et le statut. Un remboursement supérieur au reste dû est rejeté. Un prêt reçu augmente la trésorerie et la dette. Un remboursement réduit les deux. |
| Excel | La reprise exigeait de jongler entre Clients, Locations, Factures et Paiements avec des identifiants temporaires. | Une seule ligne par ancienne location. Le fichier annonce les clients réutilisés ou à créer, les versements, les lignes déjà importées et les erreurs avant confirmation. Les pièces financières existantes se corrigent depuis leurs dossiers respectifs. |
| Opérations et devis | Le nom des forfaits configurés différait de celui des menus. La validation répétée d’un devis pouvait remplacer sa facture. | Les noms des forfaits concordent dans la saisie et la conversion d’un devis vérifie l’existence d’une facture avant de créer une nouvelle référence. |

## Historique à rapprocher

L’archive initiale contient **44 factures intégrées au code**, dont **40 marquées « Payé » avec un solde positif**. Les deux champs ne permettent pas de déterminer les montants réellement encaissés. Les données intégrées au code ont aussi été retirées de l’amorçage automatique afin que l’espace privé tire son historique de la base.

Dans **Factures**, utilisez **Vérifier paiement** à partir du reçu, du relevé ou du cahier de caisse. Saisissez 0 uniquement lorsque vous avez confirmé l’absence de règlement. Vérifiez aussi les éventuels prêts déjà saisis dans « Autres entrées » avant de les enregistrer dans « Prêts », sinon le même versement peut être compté deux fois.

La série FAC suit l’ordre d’attribution des références. Les factures restent triées par date dans la liste. Une écriture interrompue après réservation d’un numéro peut laisser un saut dans la série. Les factures historiques ne sont pas renumérotées dans la base.

## Reprendre les locations avec le classeur

1. Ouvrez **Locations** dans le classeur et remplissez une ligne par prestation déjà effectuée.
2. Indiquez la date, le client, la prestation et le montant convenu. Si le montant reçu est inconnu, laissez la cellule vide. Un zéro indique un impayé vérifié.
3. Ajoutez la date réelle du versement lorsqu’un paiement a été reçu. Si le client a payé en plusieurs fois, importez le premier versement puis ajoutez les autres depuis la facture à leurs dates respectives.
4. Ouvrez **Prêts & Excel** dans le site. Choisissez votre fichier et confirmez après avoir contrôlé l’aperçu. Si le site signale une autre location du même client à la même date, ouvrez le dossier existant pour vérifier s’il s’agit d’un doublon ou d’une prestation distincte.

## Vérification et suite

Les parcours de facturation, de rapprochement, d’encaissement, de dépense financée par prêt, de remboursements partiel et total, d’import et de réimport XLSX ont été exécutés sur des données de test avec une interface simulée. La génération du rapport Excel a également été exercée. Le site en ligne, le rendu et le partage des factures dans un véritable navigateur, et la concurrence entre plusieurs comptes Firebase n’ont pas été vérifiés.

- **Avant mise en ligne**, testez sur une copie de Firebase avec les comptes de direction, de marketing et de consultation. Vérifiez en particulier les droits sur le compteur de factures et sur les journaux de mouvements, ainsi que les écritures groupées.
- **Après rapprochement**, rapprochez le solde calculé avec la caisse et les comptes réels. L’aperçu additionne les mouvements saisis depuis zéro.
- **Évolutions proposées** · Saisie d’un solde de départ par caisse, journal des avoirs et remboursements clients, association entre la facture d’un devis et la réservation de matériel issue de ce devis. Ces ajouts demandent de décider comment traiter les pièces déjà émises et les corrections.
