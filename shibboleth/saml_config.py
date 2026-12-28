import saml2
from saml2 import saml, xmldsig
import os

# Alapkönyvtár meghatározása
from constants import SERVER_BASEDIR


def _pysaml2_attribute_map_dir():
    override = os.environ.get('SAML_ATTRIBUTE_MAP_DIR', '').strip()
    if override:
        return override
    return os.path.join(os.path.dirname(saml2.__file__), 'attributemaps')


# SAML szerver konfiguráció
# DEV-ONLY alapértékek: a mock IdP (mock-idp service) felé mutatnak.
# Éles értékekhez a *-jelölt környezeti változókat kell beállítani.
SP_ENTITY_ID = os.environ.get('SP_ENTITY_ID', 'http://localhost:3000/saml2/metadata/')
SP_ACS_URL = os.environ.get('SP_ACS_URL', 'http://localhost:3000/saml2/acs/')
SP_SLO_URL = os.environ.get('SP_SLO_URL', 'http://localhost:3000/saml2/ls/')
IDP_METADATA_URL = os.environ.get(
    'IDP_METADATA_URL',
    'http://mock-idp/simplesaml/saml2/idp/metadata.php',
)
# Deterministic alternative to remote fetching (DEV): load IdP metadata from a
# local XML file (e.g. mock-idp/metadata/idp-metadata.xml). Takes precedence
# over IDP_METADATA_URL when set.
IDP_METADATA_FILE = os.environ.get('IDP_METADATA_FILE', '').strip()

if IDP_METADATA_FILE:
    METADATA_CONFIG = {
        'local': [IDP_METADATA_FILE],
    }
else:
    METADATA_CONFIG = {
        'remote': [{"url": IDP_METADATA_URL}],
    }
KEY_FILE = os.environ.get('SP_KEY_FILE', os.path.join(SERVER_BASEDIR, 'app/kulcs.key'))
CERT_FILE = os.environ.get('SP_CERT_FILE', os.path.join(SERVER_BASEDIR, 'app/kulcs.crt'))

SERVER_CONFIG = {
    "entityid": SP_ENTITY_ID,
    'metadata': METADATA_CONFIG,
    'service': {
        'sp': {
            'name': os.environ.get('SP_NAME', 'Munkafolyamat-motor Dev SP (university reference)'),
            'name_id_format': saml2.saml.NAME_FORMAT_URI,
            'endpoints': {
                # ACS (Assertion Consumer Service) endpointok
                'assertion_consumer_service': [
                    (SP_ACS_URL, saml2.BINDING_HTTP_POST),
                ],
                # Single Logout Service (SLO) endpoint
                'single_logout_service': [
                    (SP_SLO_URL, saml2.BINDING_HTTP_REDIRECT),
                ],
            },
            'allow_unsolicited': True,  # Nem kívánt SAML üzenetek engedélyezése
            'authn_requests_signed': False,  # Hitelesítési kérések aláírása
            'logout_requests_signed': True,  # Kijelentkezési kérések aláírása
            'want_assertions_signed': True,  # Assertion-ok aláírásának követelése
            'want_response_signed': True,  # Válaszok aláírásának követelése
            'signing_algorithm': saml2.xmldsig.SIG_RSA_SHA256,  # Aláírás algoritmusa
            'digest_algorithm': saml2.xmldsig.DIGEST_SHA256,  # Kivonat algoritmusa
            'attribute_map_dir': _pysaml2_attribute_map_dir(),  # Attribútum-térkép útvonala
        },
    },
    # Privát kulcs és tanúsítványok útvonala
    'key_file': KEY_FILE,
    'cert_file': CERT_FILE,
    'encryption_keypairs': [{
        'key_file': KEY_FILE,  # Titkosító kulcs
        'cert_file': CERT_FILE,  # Titkosító tanúsítvány
    }],
}

# Privát kulcs útvonala
PRIVATE_KEY_PATH = KEY_FILE
