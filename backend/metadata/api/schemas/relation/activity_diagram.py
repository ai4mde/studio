from uuid import UUID

from ninja import Field, ModelSchema

from metadata.api.schemas.classifier.class_diagram import AttributeRead
from metadata.models import ControlFlow
from metadata.models.types import RelationType


class ControlFlowRead(ModelSchema):
    attribute: AttributeRead | None
    target_class_id: UUID | None
    target_class_name: str | None

    @staticmethod
    def resolve_target_class_name(obj):
        return obj.target_class.name if obj.target_class_id else None
    
    class Meta:
        model = ControlFlow
        fields = [
            "guard",
            "weight",
            "is_else",
            "attribute",
            "operator",
            "aggregator",
            "comparison_value",
        ]


class ControlFlowCreate(ModelSchema):
    target_class: UUID | None = Field(None, alias="target_class_id")

    class Meta:
        model = ControlFlow
        fields = [
            "guard",
            "weight",
            "is_else",
            "attribute",
            "operator",
            "aggregator",
            "comparison_value",
        ]


class ControlFlowUpdate(ModelSchema):
    target_class: UUID | None = Field(None, alias="target_class_id")

    class Meta:
        model = ControlFlow
        fields = [
            "guard",
            "weight",
            "is_else",
            "attribute",
            "operator",
            "aggregator",
            "comparison_value",
        ]
        fields_optional = "__all__"


ACTIVITY_DIAGRAM_SCHEMAS = {
    RelationType.CONTROLFLOW: {
        "read": ControlFlowRead,
        "create": ControlFlowCreate,
        "update": ControlFlowUpdate,
    },
}
