"""Zernio transport restricted to discovery and validation, without publication."""
import http.client
import json
from urllib.parse import quote, urlsplit
from uuid import uuid4

NETWORKS = ("instagram", "facebook")
API_HOST = "api.zernio.com"


def destinations(settings, accounts):
    selected = []
    for network in NETWORKS:
        matches = [item for item in accounts if item.get("id") == settings[network]]
        account = matches[0] if len(matches) == 1 else {}
        # v2 can omit the additional health flags. Respect explicit negative signals in either shape.
        if not (account.get("platform") == network and account.get("status") == "connected"
                and account.get("platformStatus", "active") == "active"
                and account.get("isActive", True) is True and account.get("isEnabled", True) is True
                and account.get("needsReconnection", False) is False and account.get("profileId")):
            raise ValueError(f"Revisá las cuentas de Zernio. Falta una conexión activa de {network}.")
        selected.append(matches[0])
    if selected[0]["profileId"] != selected[1]["profileId"]:
        raise ValueError("Las cuentas de Instagram y Facebook deben pertenecer al mismo perfil de Zernio.")
    return [{"platform": "instagram", "accountId": settings["instagram"]},
            {"platform": "facebook", "accountId": settings["facebook"],
             "platformOptions": {"contentType": "reel"}}]


def check_validation(targets, result):
    def pairs(items):
        return sorted((item["platform"], item["accountId"]) for item in items)

    if (result.get("valid") is not True or result.get("issues") != []
            or pairs(result.get("destinations", [])) != pairs(targets)):
        raise ValueError("Zernio no confirmó ambas cuentas sin observaciones. Revisá el formato y las conexiones.")


def _request(host, method, path, headers, body, operation):
    connection = http.client.HTTPSConnection(host, timeout=90)
    try:
        connection.request(method, path, body, headers)
        response = connection.getresponse()
        if not 200 <= response.status < 300:
            raise ValueError(f"Zernio · {operation} recibió HTTP {response.status}. Revisá permisos y cupo.")
        return response.read()
    except (OSError, http.client.HTTPException):
        raise ValueError(f"Zernio · conexión interrumpida al {operation}. Comprobá el estado antes de repetir.") from None
    finally:
        connection.close()


class Zernio:
    def __init__(self, api_key, *, transport=_request):
        if not api_key or not api_key.isprintable():
            raise ValueError("Revisá la clave de Zernio.")
        self._key = api_key
        self._transport = transport

    def _api(self, path, operation, data=None):
        headers = {"Authorization": "Bearer " + self._key}
        body = None
        if data is not None:
            headers.update({"Idempotency-Key": str(uuid4()), "Content-Type": "application/json"})
            body = json.dumps(data).encode()
        raw = self._transport(API_HOST, "GET" if body is None else "POST", "/v2/" + path, headers, body, operation)
        try:
            response = json.loads(raw)
            return response.get("data", response)
        except (ValueError, AttributeError, TypeError):
            raise ValueError(f"Zernio · respuesta inesperada al {operation}. Revisá la versión de API.") from None

    def discover(self, settings):
        targets = destinations(settings, self._api("accounts?limit=100", "consultar cuentas"))
        path = f"accounts/{settings['instagram']}/hashtags/{quote(settings['hashtag'], safe='')}"
        return targets, self._api(path, "buscar referencias")

    def validate(self, targets, movie, caption):
        size = movie.stat().st_size
        upload = self._api("media/uploads", "preparar la carga",
                           {"filename": "reel.mp4", "size": size, "contentType": "video/mp4"})
        url = urlsplit(upload["uploadUrl"])
        if url.scheme != "https" or not url.hostname or url.username or url.port not in (None, 443):
            raise ValueError("Zernio devolvió una dirección de carga inválida.")
        # The signed PUT belongs to storage. Never forward the API credential or follow redirects.
        with movie.open("rb") as stream:
            self._transport(url.hostname, "PUT", url.path + ("?" + url.query if url.query else ""),
                     {"Content-Type": "video/mp4", "Content-Length": str(size)}, stream, "subir video")
        media = self._api("media/uploads/" + quote(upload["id"], safe="") + "/complete", "confirmar carga", {})
        result = self._api("posts/validations", "validar Reel",
                           {"platforms": targets, "content": caption, "mediaItems": [{"type": "video", "url": media["url"]}]})
        check_validation(targets, result)
