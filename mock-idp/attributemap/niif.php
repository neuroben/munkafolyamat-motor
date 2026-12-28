<?php

// Custom attribute map for the NIIF-style niifPersonOrgID attribute used by
// the Hungarian eduID federation (see shibboleth/saml_backend.py, which reads
// it by FriendlyName). The OID arc is intentionally fake (99999) because this
// is a DEV-ONLY mock IdP.

$attributemap = [
    'urn:oid:1.3.6.1.4.1.99999.2.1' => 'niifPersonOrgID',
];
