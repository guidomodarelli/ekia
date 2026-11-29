"""Copias de seguridad de lo que no se puede volver a hacer en Felia: comentarios, estados, guiones, tableros y carpetas.

Los videos no entran (pesan GB y ya están en «3 Editados»): se copian los JSON del almacén de Felia, todo menos
los archivos de video, cámara, audio y miniaturas (claves v/, c/, a/ y t/). Pesan poco: se guardan las últimas 30.

  python respaldo.py hacer              Hace una copia ahora (felia.py la hace sola una vez por día, al prender Felia).
  python respaldo.py lista              Las copias que hay, de la más nueva a la más vieja.
  python felia.py respaldo restaurar <copia> [--clave m/abc1234567.json ...]
                                        Repone una copia (o solo esas claves). Antes hace una copia de lo de ahora,
                                        así restaurar también se puede deshacer. Apaga Felia un momento.
"""
import datetime
import glob
import json
import os
import shutil
import sqlite3
import subprocess
import sys

import ff

BACKUPS_DIR = os.path.join(ff.FELIA, "respaldos")
BUCKET = "doom-videos"
MEDIA_PREFIXES = ("v/", "c/", "a/", "t/")   # video, cámara, audio y miniatura: pesan y se pueden volver a subir
KEPT_BACKUPS = 30
HOURS_BETWEEN_BACKUPS = 20
NAME_FORMAT = "%Y-%m-%d_%H%M%S"
MANIFEST_FILE = "respaldo.json"


class BackupError(Exception):
    """Algo impide hacer o reponer una copia (sin almacén, copia rota, wrangler que falla)."""


DATA_DIR = os.path.join(ff.FELIA, "datos")   # lo que Felia usa con --persist-to


def _indice_r2(data_dir):
    """La base sqlite donde el almacén local de Felia anota cada objeto (clave → archivo del blob)."""
    patron = os.path.join(data_dir, "v3", "r2", "miniflare-R2BucketObject", "*.sqlite")
    candidatos = [ruta for ruta in glob.glob(patron) if os.path.basename(ruta) != "metadata.sqlite"]
    if len(candidatos) != 1:
        raise BackupError(f"respaldo: esperaba un índice del almacén en {patron} y encontré {len(candidatos)}")
    return candidatos[0]


def _leer_indice(data_dir):
    """Las filas (clave, blob, tamaño, etag, tipo) de lo que no es un medio, leídas sin bloquear a Felia."""
    ruta = _indice_r2(data_dir)
    uri = "file:" + ruta.replace("\\", "/") + "?mode=ro"
    with sqlite3.connect(uri, uri=True, timeout=10) as conexion:
        filas = conexion.execute("SELECT key, blob_id, size, etag, http_metadata FROM _mf_objects").fetchall()
    salida = []
    for clave, blob, tam, etag, http in filas:
        if clave.startswith(MEDIA_PREFIXES) or not blob:
            continue
        try:
            tipo = json.loads(http or "{}").get("contentType") or "application/json"
        except ValueError:
            tipo = "application/json"
        salida.append({"clave": clave, "blob": blob, "tam": tam, "etag": etag, "tipo": tipo})
    return salida


def _backups(destination):
    """Las carpetas de copias que hay en `destino`, de la más nueva a la más vieja."""
    if not os.path.isdir(destination):
        return []
    nombres = []
    for nombre in os.listdir(destination):
        try:
            datetime.datetime.strptime(nombre, NAME_FORMAT)
        except ValueError:
            continue
        if os.path.isfile(os.path.join(destination, nombre, MANIFEST_FILE)):
            nombres.append(nombre)
    return [os.path.join(destination, nombre) for nombre in sorted(nombres, reverse=True)]


def create(data_dir=DATA_DIR, destination=BACKUPS_DIR, keep=KEPT_BACKUPS, reason="a mano"):
    """Copia los JSON del almacén a `destino/<fecha>` y deja solo las últimas `guardar` copias. Devuelve la carpeta nueva."""
    blobs = os.path.join(data_dir, "v3", "r2", BUCKET, "blobs")
    for vieja in glob.glob(os.path.join(destination, "*.armando")):   # una copia que quedó a medias (se cortó la luz, se cerró la compu)
        shutil.rmtree(vieja, ignore_errors=True)
    cuando = datetime.datetime.now()
    while os.path.exists(os.path.join(destination, cuando.strftime(NAME_FORMAT))):   # dos copias en el mismo segundo: la segunda va un segundo después
        cuando += datetime.timedelta(seconds=1)
    carpeta = os.path.join(destination, cuando.strftime(NAME_FORMAT))
    temporal = carpeta + ".armando"
    os.makedirs(temporal, exist_ok=True)
    copiadas, salteadas = [], []
    for intento in range(2):   # si Felia pisó un objeto mientras se copiaba, su blob viejo ya no está: se relee el índice una vez
        pendientes = {fila["clave"]: fila for fila in _leer_indice(data_dir)}
        for hecha in copiadas:
            pendientes.pop(hecha["clave"], None)
        salteadas = []
        for clave, fila in pendientes.items():
            origen, final = os.path.join(blobs, fila["blob"]), os.path.join(temporal, *clave.split("/"))
            os.makedirs(os.path.dirname(final), exist_ok=True)
            try:
                shutil.copyfile(origen, final)
            except FileNotFoundError:
                salteadas.append(clave)
                continue
            copiadas.append({k: fila[k] for k in ("clave", "tam", "etag", "tipo")})
        if not salteadas:
            break
    manifiesto = {"creado": datetime.datetime.now().astimezone().isoformat(timespec="seconds"), "motivo": reason,
                  "objetos": sorted(copiadas, key=lambda f: f["clave"]), "sin_copiar": salteadas}
    with open(os.path.join(temporal, MANIFEST_FILE), "w", encoding="utf-8") as archivo:
        json.dump(manifiesto, archivo, ensure_ascii=False, indent=1)
    os.replace(temporal, carpeta)   # recién completa pasa a llamarse con la fecha: una copia a medias nunca se confunde con una buena
    for vieja in _backups(destination)[keep:]:
        shutil.rmtree(vieja, ignore_errors=True)
    return carpeta, manifiesto


def create_if_due(data_dir=DATA_DIR, destination=BACKUPS_DIR, hours=HOURS_BETWEEN_BACKUPS):
    """La copia de todos los días: la hace si la última tiene más de `horas`. Nunca frena a Felia: si falla, avisa y sigue."""
    try:
        ultima = _backups(destination)[:1]
        if ultima:
            cuando = datetime.datetime.strptime(os.path.basename(ultima[0]), NAME_FORMAT)
            if datetime.datetime.now() - cuando < datetime.timedelta(hours=hours):
                return None
        carpeta, manifiesto = create(data_dir, destination, reason="automática")
        return carpeta
    except Exception as error:   # una copia que falla no puede dejar a Felia apagada
        print(f"⚠️  respaldo.create_if_due: no pude hacer la copia de todos los días ({type(error).__name__}: {error})", file=sys.stderr)
        return None


def restore(backup_dir, keys=None, felia_dir=ff.FELIA, data_dir=DATA_DIR):
    """Escribe en el almacén los objetos de una copia (todos o solo `claves`) con wrangler, desde `carpeta_felia` (la de wrangler.toml).

    Felia tiene que estar apagado: otro wrangler en la misma carpeta le rompe el armado. Devuelve las claves repuestas.
    """
    with open(os.path.join(backup_dir, MANIFEST_FILE), encoding="utf-8") as archivo:
        manifiesto = json.load(archivo)
    objetos = manifiesto["objetos"]
    if keys:
        faltan = sorted(set(keys) - {o["clave"] for o in objetos})
        if faltan:
            raise BackupError(f"respaldo.restore: la copia {os.path.basename(backup_dir)} no tiene {', '.join(faltan)}")
        objetos = [o for o in objetos if o["clave"] in set(keys)]
    repuestos = []
    for objeto in objetos:
        archivo = os.path.join(backup_dir, *objeto["clave"].split("/"))
        comando = ff.wrangler("r2", "object", "put", f"{BUCKET}/{objeto['clave']}", "--file", archivo,
                              "--content-type", objeto["tipo"], "--local", "--persist-to", data_dir)
        resultado = subprocess.run(comando, cwd=felia_dir, env=ff.environment(), capture_output=True, text=True, errors="replace")
        if resultado.returncode != 0:
            raise BackupError(f"respaldo.restore: wrangler no pudo escribir {objeto['clave']} "
                                f"(salida {resultado.returncode}): {(resultado.stderr or resultado.stdout).strip()[-400:]}")
        repuestos.append(objeto["clave"])
    return repuestos


def list_backups(destination=BACKUPS_DIR):
    """Imprime las copias que hay."""
    copias = _backups(destination)
    if not copias:
        print(f"Todavía no hay copias en {destination}")
        return
    for carpeta in copias:
        with open(os.path.join(carpeta, MANIFEST_FILE), encoding="utf-8") as archivo:
            manifiesto = json.load(archivo)
        comentarios = 0
        for objeto in manifiesto["objetos"]:
            if objeto["clave"].startswith("m/"):
                try:
                    with open(os.path.join(carpeta, *objeto["clave"].split("/")), encoding="utf-8") as meta:
                        comentarios += len(json.load(meta).get("comments") or [])
                except (OSError, ValueError):
                    pass
        print(f"{os.path.basename(carpeta)}  {len(manifiesto['objetos']):4d} objetos · {comentarios} comentarios · {manifiesto.get('motivo', '')}")


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in ("hacer", "lista"):
        sys.exit(__doc__)
    if sys.argv[1] == "hacer":
        carpeta, manifiesto = create()
        print(f"✔ Copia hecha: {carpeta} ({len(manifiesto['objetos'])} objetos)"
              + (f" · ⚠️ sin copiar: {', '.join(manifiesto['sin_copiar'])}" if manifiesto["sin_copiar"] else ""))
    else:
        list_backups()
