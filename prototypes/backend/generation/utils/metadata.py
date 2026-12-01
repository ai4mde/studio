import json
import keyword
import re
from collections.abc import Iterator
from typing import Any


JsonObject = dict[str, Any]


class Metadata:
    def __init__(self, value: str | JsonObject):
        data = json.loads(value) if isinstance(value, str) else value
        if not isinstance(data, dict):
            raise ValueError("Generator metadata must be a JSON object")
        if not isinstance(data.get("diagrams"), list):
            raise ValueError("Generator metadata is missing its diagrams list")
        if not isinstance(data.get("interfaces"), list):
            raise ValueError("Generator metadata is missing its interfaces list")
        if not isinstance(data.get("use_authentication"), bool):
            raise ValueError("Generator metadata is missing its authentication setting")

        self.data: JsonObject = data
        self._diagrams: dict[str, JsonObject] = {}
        self._nodes: dict[str, JsonObject] = {}
        self._classifiers: dict[str, JsonObject] = {}
        self._edges: dict[str, JsonObject] = {}
        self._relations: dict[str, JsonObject] = {}
        self._interfaces: dict[str, JsonObject] = {}
        self._interfaces_by_app_name: dict[str, JsonObject] = {}
        self._pages: dict[str, JsonObject] = {}
        self._sections: dict[str, JsonObject] = {}
        self._categories: dict[str, JsonObject] = {}

        # A classifier or relation can appear in multiple diagrams. Index its
        # first occurrence while keeping every diagram's nodes and edges intact.
        for diagram in self.diagrams:
            self._diagrams.setdefault(diagram["id"], diagram)
            for node in diagram.get("nodes", []):
                self._nodes.setdefault(node["id"], node)
                classifier = node["classifier"]
                self._classifiers.setdefault(classifier["id"], classifier)
            for edge in diagram.get("edges", []):
                self._edges.setdefault(edge["id"], edge)
                relation = edge["relation"]
                self._relations.setdefault(relation["id"], relation)

        for interface in self.interfaces:
            self._interfaces.setdefault(interface["id"], interface)
            app_name = self.app_name(interface)
            existing = self._interfaces_by_app_name.get(app_name)
            if existing is not None and existing["id"] != interface["id"]:
                raise ValueError(f"Multiple interfaces produce the app name {app_name!r}")
            self._interfaces_by_app_name[app_name] = interface

            for field, index in (
                ("pages", self._pages),
                ("sections", self._sections),
                ("categories", self._categories),
            ):
                for item in interface.get(field, []):
                    index.setdefault(item["id"], item)

    @property
    def use_authentication(self) -> bool:
        return self.data["use_authentication"]

    @property
    def interfaces(self) -> list[JsonObject]:
        return self.data["interfaces"]

    @property
    def diagrams(self) -> list[JsonObject]:
        return self.data["diagrams"]

    @staticmethod
    def _raw_name(value: str | JsonObject) -> str:
        if isinstance(value, str):
            return value

        name = value.get("name")
        if name is None:
            nested_data = value.get("data")
            if isinstance(nested_data, dict):
                name = nested_data.get("name")
        if not isinstance(name, str):
            raise ValueError("Expected an object with a string name")
        return name

    @staticmethod
    def _sanitize_name(name: str, prefix: str) -> str:
        name = name.replace(" ", "_").replace("-", "_")
        name = re.sub(r"[^a-zA-Z0-9_]", "", name)
        name = re.sub(r"_+", "_", name)
        if not name:
            raise ValueError("A generated name cannot be empty")
        if keyword.iskeyword(name):
            name = "nm_" + name
        if name[0].isdigit():
            name = prefix + name
        return name

    @classmethod
    def app_name(cls, interface: str | JsonObject) -> str:
        return cls._sanitize_name(cls._raw_name(interface), "app_")

    @classmethod
    def project_name(cls, project: str) -> str:
        return cls._sanitize_name(project, "project_")

    @classmethod
    def model_name(cls, classifier: str | JsonObject) -> str:
        name = cls._raw_name(classifier)
        if name.lower() == "user":
            name = "cls_user"
        return cls._sanitize_name(name, "cls_")

    @classmethod
    def attribute_name(cls, attribute: str | JsonObject) -> str:
        return cls._sanitize_name(cls._raw_name(attribute), "att_")

    @classmethod
    def operation_name(cls, operation: str | JsonObject) -> str:
        return cls._sanitize_name(cls._raw_name(operation), "method_")

    @classmethod
    def page_name(cls, page: str | JsonObject) -> str:
        name = cls._raw_name(page)
        if name.lower() == "base":
            name = "page_base"
        return cls._sanitize_name(name, "page_")

    @classmethod
    def section_name(cls, section: str | JsonObject) -> str:
        return cls._sanitize_name(cls._raw_name(section), "section_")

    @classmethod
    def category_name(cls, category: str | JsonObject | None) -> str | None:
        if category is None:
            return None
        if isinstance(category, str) and category == "":
            return ""
        return cls._sanitize_name(cls._raw_name(category), "category_")

    def iter_diagrams(self, diagram_type: str | None = None) -> Iterator[JsonObject]:
        for diagram in self.diagrams:
            if diagram_type is None or diagram["type"] == diagram_type:
                yield diagram

    def iter_nodes(
        self,
        *,
        diagram_type: str | None = None,
        classifier_type: str | None = None,
    ) -> Iterator[JsonObject]:
        for diagram in self.iter_diagrams(diagram_type):
            for node in diagram.get("nodes", []):
                if classifier_type is None or node["classifier"]["type"] == classifier_type:
                    yield node

    def iter_classifiers(
        self,
        *,
        diagram_type: str | None = None,
        classifier_type: str | None = None,
    ) -> Iterator[JsonObject]:
        """Yield each classifier once, even if placed in multiple diagrams."""
        seen: set[str] = set()
        for node in self.iter_nodes(diagram_type=diagram_type, classifier_type=classifier_type):
            classifier = node["classifier"]
            if classifier["id"] not in seen:
                seen.add(classifier["id"])
                yield classifier

    def iter_edges(
        self,
        *,
        diagram_type: str | None = None,
        relation_type: str | None = None,
    ) -> Iterator[JsonObject]:
        for diagram in self.iter_diagrams(diagram_type):
            for edge in diagram.get("edges", []):
                if relation_type is None or edge["relation"]["type"] == relation_type:
                    yield edge

    def iter_relations(
        self,
        *,
        diagram_type: str | None = None,
        relation_type: str | None = None,
    ) -> Iterator[JsonObject]:
        """Yield each relation once, even if drawn in multiple diagrams."""
        seen: set[str] = set()
        for edge in self.iter_edges(diagram_type=diagram_type, relation_type=relation_type):
            relation = edge["relation"]
            if relation["id"] not in seen:
                seen.add(relation["id"])
                yield relation

    def get_diagram(self, diagram_id: str) -> JsonObject | None:
        return self._diagrams.get(str(diagram_id))

    def get_node(self, node_id: str) -> JsonObject | None:
        return self._nodes.get(str(node_id))

    def get_classifier(self, classifier_id: str) -> JsonObject | None:
        return self._classifiers.get(str(classifier_id))

    def get_edge(self, edge_id: str) -> JsonObject | None:
        return self._edges.get(str(edge_id))

    def get_relation(self, relation_id: str) -> JsonObject | None:
        return self._relations.get(str(relation_id))

    def get_interface(self, interface_id: str) -> JsonObject | None:
        return self._interfaces.get(str(interface_id))

    def get_interface_by_name(self, name: str) -> JsonObject | None:
        return next((item for item in self.interfaces if item["name"] == name), None)

    def get_interface_by_app_name(self, app_name: str) -> JsonObject | None:
        return self._interfaces_by_app_name.get(app_name)

    def get_page(self, page_id: str) -> JsonObject | None:
        return self._pages.get(str(page_id))

    def get_section(self, section_id: str) -> JsonObject | None:
        return self._sections.get(str(section_id))

    def get_category(self, category_id: str) -> JsonObject | None:
        return self._categories.get(str(category_id))

    def outgoing_edges(self, node_id: str, diagram: JsonObject) -> list[JsonObject]:
        """Match a diagram node ID, not a classifier ID."""
        return [edge for edge in diagram.get("edges", []) if edge["source"] == str(node_id)]

    def incoming_edges(self, node_id: str, diagram: JsonObject) -> list[JsonObject]:
        return [edge for edge in diagram.get("edges", []) if edge["target"] == str(node_id)]

    def relations_for_classifier(
        self, classifier_id: str, *, relation_type: str | None = None
    ) -> list[JsonObject]:
        """Relation endpoints are classifier IDs, not diagram node IDs."""
        return [
            relation
            for relation in self.iter_relations(relation_type=relation_type)
            if str(classifier_id) in (relation["source"], relation["target"])
        ]

    @staticmethod
    def sections_for_page(interface: JsonObject, page: JsonObject) -> list[JsonObject]:
        """Resolve page-section links in their declared display order."""
        sections_by_id = {section["id"]: section for section in interface.get("sections", [])}
        sections = []
        for link in sorted(page.get("page_sections", []), key=lambda item: item["order"]):
            section_id = link["section"]
            if section_id not in sections_by_id:
                raise ValueError(f"Page {page['id']} references unknown section {section_id}")
            sections.append(sections_by_id[section_id])
        return sections

    @staticmethod
    def selected_attributes(section: JsonObject) -> list[JsonObject]:
        """Return nested attributes selected for this section, in display order."""
        links = sorted(section.get("attributes", []), key=lambda item: item["order"])
        return [link["attribute"] for link in links]

    @staticmethod
    def selected_operations(section: JsonObject) -> list[JsonObject]:
        return [link["operation"] for link in section.get("operations", [])]

    @staticmethod
    def enum_literals(attribute: JsonObject) -> list[str]:
        enum = attribute.get("enum")
        if not enum:
            return []
        return [
            literal["value"]
            for literal in sorted(enum.get("literals", []), key=lambda item: item["order"])
        ]
