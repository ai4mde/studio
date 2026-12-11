from ninja import ModelSchema
from uuid import UUID

from diagram.models import Node

from metadata.api.schemas.classifier import (
    ClassifierCreate,
    ClassifierRead,
    ClassifierUpdate,
)


class NodeRead(ModelSchema):
    classifier: ClassifierRead  # type: ignore[valid-type]

    class Meta:
        model = Node
        fields = [
            "id",
            "diagram",
            "classifier",
            "parent",
            "x_position",
            "y_position",
            "height",
            "width",
            "color",
            "font",
        ]


class NodeCreate(ModelSchema):
    # Send either a new classifier, or the id of an existing one
    classifier: ClassifierCreate | None = None  # type: ignore[valid-type]
    classifier_id: UUID | None = None

    class Meta:
        model = Node
        fields = [
            "parent",
            "x_position",
            "y_position",
            "height",
            "width",
            "color",
            "font",
        ]
        fields_optional = [
            "parent",
            "x_position",
            "y_position",
            "height",
            "width",
            "color",
            "font",
        ]


class NodeUpdate(ModelSchema):
    classifier: ClassifierUpdate | None = None
    # Switch the node to an existing classifier
    classifier_id: UUID | None = None

    class Meta:
        model = Node
        fields = [
            "parent",
            "x_position",
            "y_position",
            "height",
            "width",
            "color",
            "font",
        ]
        fields_optional = "__all__"
