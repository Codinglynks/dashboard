-- Le nom du titulaire du compte Pronote n'est plus conservé en clair (il reste dans data_enc, chiffré).
UPDATE pronote_accounts SET label = NULL;
