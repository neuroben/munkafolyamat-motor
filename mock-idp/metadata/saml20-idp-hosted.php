<?php

// DEV-ONLY mock IdP hosted metadata. Entity ID is the browser-reachable
// metadata URL (mock-idp is published on host port 8089).

$metadata['http://localhost:8089/simplesaml/saml2/idp/metadata.php'] = [
    'host' => '__DEFAULT__',
    'privatekey' => 'server.key',
    'certificate' => 'server.crt',
    'auth' => 'example-userpass',
];
