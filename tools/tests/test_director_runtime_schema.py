"""Inference contract. No model download needed."""
import json

import pytest

from director.schema import array_schema, choice_schema, object_schema, parse_answer


def test_closed_object_uses_only_the_requested_choices():
    schema = object_schema(shots=array_schema(choice_schema(["camera", "insert"]), 3))
    assert schema == {
        "type": "object", "additionalProperties": False, "required": ["shots"],
        "properties": {"shots": {"type": "array", "items": {"type": "string", "enum": ["camera", "insert"]},
                                 "maxItems": 3}},
    }, ("ERROR: el contrato no limita los planos. POR QUÉ: la IA puede inventar recursos o claves. "
        "CÓMO: revisá los constructores en tools/director/schema.py.")


def test_valid_response_keeps_order_and_values():
    raw = '{"shots":[{"frame":2,"asset":"calendar","visible":false}],"reason":"Cita"}'
    assert parse_answer(raw, shot_list()) == {
        "shots": [{"asset": "calendar", "frame": 2, "visible": False}], "reason": "Cita",
    }, ("ERROR: cambió la indicación válida. POR QUÉ: los cortes dependen de esos valores exactos. "
        "CÓMO: conservá los datos al decodificar en tools/director/schema.py.")


def shot_list():
    shot = object_schema(frame={"type": "integer", "minimum": 0, "maximum": 3},
                         asset=choice_schema(["calendar", "clock"]), visible={"type": "boolean"})
    return object_schema(shots={**array_schema(shot, 1), "minItems": 1},
                         reason={"type": "string", "minLength": 1, "maxLength": 12})


@pytest.mark.parametrize("change", [
    {'shots': []}, {'shots': ["mal"]}, {'shots': [{"frame": 1}]},
    {'shots': [{"frame": 1, "asset": "clock", "visible": True}] * 2},
    {'shots': [{"frame": 4, "asset": "clock", "visible": True}]},
    {'shots': [{"frame": -1, "asset": "clock", "visible": True}]},
    {'shots': [{"frame": True, "asset": "clock", "visible": True}]},
    {'shots': [{"frame": 2, "asset": "unknown", "visible": True}]},
    {'shots': [{"frame": 2, "asset": "clock", "visible": 1}]},
    {"unrequested": True}, {"reason": ""}, {"reason": "demasiado largo"},
])
def test_unusable_plan_is_rejected(change):
    base = {"shots": [{"frame": 1, "asset": "clock", "visible": True}], "reason": "Cita"}
    with pytest.raises(RuntimeError, match="esquema"):
        parse_answer(json.dumps({**base, **change}), shot_list())


@pytest.mark.parametrize("raw", [
    'null', '[]', '{"rating": 2, "rating": 3}', '{"rating": NaN}', '{"rating": Infinity}',
    '{"rating":1e350}', '{"rating":true}', '{"rating":4}', '{"rating":3} texto', '{"rating":',
])
def test_invalid_json_or_out_of_range_score_cannot_be_used(raw):
    with pytest.raises(RuntimeError, match="JSON|esquema"):
        parse_answer(raw, object_schema(rating={"type": "number", "maximum": 3}))
