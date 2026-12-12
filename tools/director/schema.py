"""JSON Schema subset shared by director requests and their validation."""
import json
import math


def object_schema(**fields):
    """Require the specified fields and reject any others."""
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


def choice_schema(values):
    """Constrain selection to the identifiers provided by the kit."""
    return {"type": "string", "enum": list(values)}


def array_schema(item, maximum):
    """Allow up to maximum entries matching item."""
    return {"type": "array", "items": item, "maxItems": maximum}


def _unique_keys(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("El modelo devolvió claves repetidas.")
    return fields


def _validate(value, schema, location):
    """Locate the first mismatch without including transcript data in the error."""
    kind = schema["type"]
    if kind == "object":
        fields = schema["properties"]
        allowed = (isinstance(value, dict) and all(name in value for name in schema.get("required", []))
                   and (schema.get("additionalProperties", True) or value.keys() <= fields.keys()))
        if allowed:
            for name, child in fields.items():
                if name in value:
                    _validate(value[name], child, f"{location}.{name}")
    elif kind == "array":
        allowed = (isinstance(value, list)
                   and schema.get("minItems", 0) <= len(value) <= schema.get("maxItems", math.inf))
        if allowed:
            for index, element in enumerate(value):
                _validate(element, schema["items"], f"{location}[{index}]")
    elif kind == "string":
        allowed = (isinstance(value, str)
                   and schema.get("minLength", 0) <= len(value) <= schema.get("maxLength", math.inf))
    elif kind in ("number", "integer"):
        allowed = (type(value) is int or (kind == "number" and type(value) is float and math.isfinite(value)))
        allowed = allowed and schema.get("minimum", -math.inf) <= value <= schema.get("maximum", math.inf)
    elif kind == "boolean":
        allowed = isinstance(value, bool)
    elif kind == "null":
        allowed = value is None
    else:
        raise RuntimeError(f"Tipo de esquema desconocido en {location}. Revisá tools/director/schema.py.")
    if not allowed or ("enum" in schema and value not in schema["enum"]):
        raise RuntimeError(f"La respuesta del modelo no respeta el esquema en {location}. "
                           "Revisá el pedido y sus opciones antes de renderizar.")


def parse_answer(raw, schema):
    """Validate the message before it can drive an edit."""
    try:
        answer = json.loads(raw, object_pairs_hook=_unique_keys)
    except (ValueError, TypeError, RecursionError) as error:
        raise RuntimeError("El modelo local devolvió JSON inválido. Revisá la respuesta y el límite de tokens.") from error
    _validate(answer, schema, "$")
    return answer
