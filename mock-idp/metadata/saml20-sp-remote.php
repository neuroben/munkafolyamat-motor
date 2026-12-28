<?php

// DEV-ONLY service provider registrations for the mock IdP:
// 1. formworkflow-local — the TypeScript SAML SP in backend/
// 2. university-flask — the reference Python SP in shibboleth/ (adapted config)

$metadata['http://localhost:8088/api/auth/saml/metadata'] = [
    // DEV-ONLY public cert of backend/.certs-saml/sp.crt (regenerate with:
    // node -e "console.log(require('fs').readFileSync('backend/.certs-saml/sp.crt','utf8').replace(/-----[^-]+-----/g,'').replace(/\s+/g,''))")
    'certData' => 'MIICwDCCAaigAwIBAgIIfURq05QAc8QwDQYJKoZIhvcNAQELBQAwIDEeMBwGA1UEAxMVZm9ybXdvcmtmbG93LWxvY2FsLXNwMB4XDTI2MTAxNjA5NTI1NFoXDTI4MTAxNzA5NTI1NFowIDEeMBwGA1UEAxMVZm9ybXdvcmtmbG93LWxvY2FsLXNwMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArxvkG0trkPNhlrUaJgQBmcza1ivMvn8DU5vRyVKWk1JKHy584YzOy7mlmGzfTt9D6cb+P3oyuqHPFV4oZERkupGCP6OGeL2Jpj5gjdsu37SoTHguNKPAnokCv5aDRg8TFIvCnZXZdlixTdBRpIkjTLZdbkvkJ4pcLcdGkalsldTNdAediKAgmfHGdj7OUTKCDKXQAPj4PD2GtIhRJH4zrR5POWrIN1m6xDBJ9nyXVFFN4XYtBWz1JKC8jCBWlf2ac9hClwSlbhW71qeFS4Ov57U9RRTBtap40+i95XBZZkIV7gKr4TBMh249dbhHZ7WT60bKgmEse7yuWT544lgOjQIDAQABMA0GCSqGSIb3DQEBCwUAA4IBAQAhXEMk1KX9dFVb85l7vJWE1HGBPF6rWVhXYvvlaWtAvJZ8bwDknKWnojaNZSbAaDt5BzwNQZalyQfwHuWFtXvKy6pX6i3Hhf+GRnvflTe6aKkevqqh/IYptnq1XEPB9lR8hzmv98C/IxRAaO9iFbaOl/hA7ayVBp9BgABk9BL9EOkNPctK89YrZ/jgJH2wzkfToTZTpTZUqeO6lhz+h3XV4b/3KZ2RLHwdthiZdDy0ekRkfgJAC5u93jYdv+6gMmuwlx1NfBrihTEWibo+xhPu1PgkKqMYme2Erv752/gBQ8jl9aGplB1KwuZ7KaPHSXc6lIo8ZUrSDJYToxu1q9Lk',
    'AssertionConsumerService' => [
        [
            'Binding' => 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST',
            'Location' => 'http://localhost:8088/api/auth/saml/acs',
            'index' => 0,
        ],
    ],
];

$metadata['http://localhost:3000/saml2/metadata/'] = [
    'AssertionConsumerService' => [
        [
            'Binding' => 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST',
            'Location' => 'http://localhost:3000/saml2/acs/',
            'index' => 0,
        ],
    ],
];
