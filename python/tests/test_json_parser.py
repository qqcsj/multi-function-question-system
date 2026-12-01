import pytest

from app.json_parser import extract_first_json


@pytest.mark.parametrize("raw", ['{"ok":true}', '```json\n{"ok":true}\n```', '说明文字：{"ok":true}\n结束'])
def test_common_formats(raw):
    assert extract_first_json(raw) == {"ok": True}


@pytest.mark.parametrize("raw", ['{"source_ids":[],"source_ids":["S99"]}', '{"number":NaN}', "[" * 2000,
                                  "[" * 33 + "garbage", "x" * 100001])
def test_reject_ambiguous_or_resource_heavy_json(raw):
    with pytest.raises(ValueError):
        extract_first_json(raw)
