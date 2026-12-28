FROM python:3.11-slim
LABEL authors="kyberszittya"

# Alapvető csomagok telepítése
RUN apt-get update && apt-get install -y \
    libxml2-dev \
    libxmlsec1-dev \
    libxmlsec1-openssl \
    pkg-config \
    xmlsec1 \
    postgresql \
    libpq-dev

# Python környezet beállítása
ENV PYTHONDONTWRITEBYTECODE 1
ENV PYTHONUNBUFFERED 1

# Alkalmazás munkakönyvtárának létrehozása
WORKDIR /app

# Szükséges csomagok listájának másolása
COPY requirements-shib.txt /app/

# Alkalmazásfájlok másolása
COPY . /app/

# Python csomagok telepítése
RUN pip install --no-cache-dir -r requirements-shib.txt

# SAML tanúsítványok és kulcsok helyének megadása
# Helyettesítse a "kulcs.crt" és "kulcs.key" fájlokat saját tanúsítványaival

COPY kulcs.crt /app/kulcs.crt
COPY kulcs.key /app/kulcs.key

# Alkalmazás indítása Gunicorn segítségével
CMD ["gunicorn", "-w", "4", "-b", "0.0.0.0:3000", "saml_gunicorn:app"]
