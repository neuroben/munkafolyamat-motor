import datetime
import os

from saml2 import saml
import saml2
from saml2.client import Saml2Client
from saml2.config import SPConfig
from saml2.metadata import entity_descriptor
from saml2 import config
from flask import Flask, Response, redirect, request
import jwt
from lxml import etree

# Konfiguráció és privát kulcs importálása
from saml_config import SERVER_CONFIG, PRIVATE_KEY_PATH

# Sikeres ACS utáni átirányítás célja (a JWT `token` query-parammal).
# DEV-ONLY alapérték: a Munkafolyamat-motor edge login-oldala.
POST_LOGIN_REDIRECT_BASE = os.environ.get(
    'POST_LOGIN_REDIRECT_BASE', 'http://localhost:8088/login')


class ServiceServer:

    def __init__(self):
        # Privát kulcs betöltése
        with open(PRIVATE_KEY_PATH, 'r') as key_file:
            self.PRIVATE_KEY = key_file.read()
        self.app = Flask(__name__)
        # SAML2 kliens inicializálása
        self.saml_client = self.initialize_saml_client()
        # Útvonalak hozzáadása
        self.add_routes()

    def initialize_saml_client(self):
        # SAML kliens konfigurálása
        conf = config.SPConfig()
        conf.load(SERVER_CONFIG)
        return Saml2Client(config=conf)

    def add_routes(self):
        # Metadata generálása
        @self.app.route('/saml2/metadata/')
        def saml_metadata():
            # Metadata létrehozása a konfiguráció alapján
            sp_config = SPConfig()
            sp_config.load(SERVER_CONFIG)
            metadata = entity_descriptor(sp_config)
            # Metadata visszaadása XML formátumban
            return Response(metadata.to_string(), content_type='application/xml')

        # Assertion Consumer Service (ACS) útvonal
        @self.app.route('/saml2/acs/', methods=['POST'])
        def acs():
            # SAML válasz feldolgozása
            saml_response = request.form.get('SAMLResponse')
            authn_response = self.saml_client.parse_authn_request_response(
                saml_response,
                binding='urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST'
            )

            # Hitelesítés ellenőrzése
            if authn_response is not None and authn_response.ava:
                user_info = authn_response.ava  # Felhasználói attribútumok kinyerése
                tree = etree.fromstring(authn_response.xmlstr)
                attributes = tree.findall(".//{urn:oasis:names:tc:SAML:2.0:assertion}Attribute")

                # Specifikus attribútum (pl. niifPersonOrgID) keresése
                niif_person_org_id = None
                for attr in attributes:
                    if attr.attrib.get('FriendlyName') == 'niifPersonOrgID':
                        _niif_person_org_id = attr.findtext(".//{urn:oasis:names:tc:SAML:2.0:assertion}AttributeValue")
                        niif_person_org_id = _niif_person_org_id
                if niif_person_org_id is not None:
                    user_info['niifPersonOrgID'] = niif_person_org_id

                # JWT token generálása a felhasználói adatokkal
                token = jwt.encode({
                    'sub': user_info,
                    'exp': datetime.datetime.utcnow() + datetime.timedelta(hours=1)
                }, self.PRIVATE_KEY, algorithm='RS256')

                # Felhasználó átirányítása a céloldalra a tokennel
                return redirect(f"{POST_LOGIN_REDIRECT_BASE}?token={token}")
            else:
                return "Authentication failed"

        @self.app.route('/login')
        def login():
            # AuthnRequest létrehozása és IdP-hez irányítás
            binding, authn_request = self.saml_client.prepare_for_authenticate()
            # Binding típus alapján átirányítás
            for header, value in authn_request['headers']:
                if header == 'Location':
                    redirect_url = value
                    return redirect(redirect_url)

            return "Error: No Location header found", 400
