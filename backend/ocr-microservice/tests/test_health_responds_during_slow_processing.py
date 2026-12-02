"""/health debe responder mientras se procesa un albarán lento.

Si el procesamiento bloquea el bucle de eventos, el healthcheck de Docker no
obtiene respuesta y el contenedor se mata a mitad de lectura (exit 137).

Ejecutar desde backend/ocr-microservice:
  python3 -m unittest tests.test_health_responds_during_slow_processing
Necesita fastapi, python-multipart, httpx y pydantic-settings (no EasyOCR).
"""
import asyncio
import sys
import time
import types
import unittest

# Sustituir los módulos pesados (EasyOCR, OpenCV) antes de importar la app.
sys.modules.setdefault("cv2", types.ModuleType("cv2"))
for name, cls in (
    ("app.services.document_processor", "DocumentProcessor"),
    ("app.services.catalog_extraction_service", "CatalogExtractionService"),
):
    stub = types.ModuleType(name)
    setattr(stub, cls, object)
    sys.modules.setdefault(name, stub)

import httpx  # noqa: E402

from app import main  # noqa: E402

SLOW_SECONDS = 1.5


class SlowProcessor:
    def process_image(self, **_kwargs):
        time.sleep(SLOW_SECONDS)  # como EasyOCR: CPU síncrona
        return {"success": False, "error": "lento"}


class HealthDuringProcessingTest(unittest.TestCase):
    def test_health_answers_before_slow_image_finishes(self):
        main.document_processor = SlowProcessor()

        async def scenario():
            transport = httpx.ASGITransport(app=main.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://ocr") as client:
                async def upload():
                    await client.post("/ocr/image", files={"file": ("a.jpg", b"x", "image/jpeg")})
                    return time.monotonic()

                async def health():
                    await asyncio.sleep(0.2)  # la lectura ya ha empezado
                    response = await client.get("/health")
                    return response.status_code, time.monotonic()

                upload_done, (status, health_done) = await asyncio.gather(upload(), health())
                return status, health_done, upload_done

        status, health_done, upload_done = asyncio.run(scenario())
        self.assertEqual(status, 200)
        # /health no espera a que termine la lectura lenta.
        self.assertLess(health_done, upload_done - SLOW_SECONDS / 2)


if __name__ == "__main__":
    unittest.main()
