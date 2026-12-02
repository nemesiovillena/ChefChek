FROM python:3.11-slim

# Configurar working directory
WORKDIR /app

# Instalar dependencias del sistema
RUN apt-get update && apt-get install -y \
    libgl1 \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    libgomp1 \
    wget \
    gcc \
    g++ \
    libfreetype6 \
    libjpeg-dev \
    libpng-dev \
    zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*

# Instalar Poppler para conversión PDF
RUN apt-get update && apt-get install -y \
    poppler-utils \
    && rm -rf /var/lib/apt/lists/*

# Copiar requirements
COPY requirements.txt .

# Instalar dependencias Python
RUN pip install --no-cache-dir -r requirements.txt

# Modelos de EasyOCR dentro de la imagen: si no, cada arranque los descarga
# de internet antes de poder atender peticiones.
RUN python -c "import easyocr; easyocr.Reader(['es', 'en'], gpu=False)"

# Copiar aplicación
COPY app/ ./app/

# Crear directorio de logs
RUN mkdir -p logs

# Exponer puerto
EXPOSE 8000

# Variables de entorno
ENV PYTHONUNBUFFERED=1
ENV OCR_LANGUAGE=es
ENV OCR_USE_GPU=False
ENV OCR_CONFIDENCE_THRESHOLD=0.7

# Health check (wget ya está disponible vía apt; evita depender de curl)
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD wget -qO- http://localhost:8000/health || exit 1

# Comando de inicio
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]