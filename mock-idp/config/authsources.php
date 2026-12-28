<?php
// Local demo only: shared with scripts/seed-university-demo.mjs.
$users = json_decode(file_get_contents(__DIR__ . '/demo-users.json'), true, 512, JSON_THROW_ON_ERROR);
$demoUsers = [];
foreach ($users as $user) {
    $demoUsers[$user['login'] . ':' . $user['password']] = [
        'urn:oid:1.3.6.1.4.1.5923.1.1.1.6' => [$user['email']],
        'urn:oid:0.9.2342.19200300.100.1.3' => [$user['email']],
        'urn:oid:2.16.840.1.113730.3.1.241' => [$user['last_name'] . ' ' . $user['first_name']],
        'urn:oid:2.5.4.42' => [$user['first_name']],
        'urn:oid:2.5.4.4' => [$user['last_name']],
        'urn:oid:1.3.6.1.4.1.5923.1.1.1.1' => ['employee'],
        'urn:oid:2.5.4.11' => [$user['department']],
        'urn:oid:1.3.6.1.4.1.99999.2.1' => [$user['orgId']],
    ];
}
$config = [
    'admin' => ['core:AdminPassword'],
    'example-userpass' => ['exampleauth:UserPass', 'users' => $demoUsers],
];
