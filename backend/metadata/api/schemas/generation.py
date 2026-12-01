from ninja import Schema


class GenerateAttribute(Schema):
    name: str
    type: str
    description: str
    model: str = "openai/gpt-oss-120b"


class GenerateMethod(Schema):
    name: str
    description: str
    model: str = "openai/gpt-oss-120b"