from typing import List
import sys
from utils.definitions.model import Model, Attribute, AttributeType, CustomMethod, define_cardinality
from utils.file_generation import generate_output_file
import json
from utils.sanitization import model_name_sanitization, attribute_name_sanitization, project_name_sanitization, custom_method_name_sanitization
from utils.loading_json_utils import get_apps, get_enum_literals


def retrieve_class_name_by_id(node_id: str, diagram: str) -> str:
    """Function that finds a 'node' in 'diagram' by id and builds a foreign model attribute for it"""
    for node in diagram["nodes"]:
        if node["id"] != node_id:
            continue
        if node["classifier"]["type"] == "class":
            return model_name_sanitization(node["classifier"]["data"]["name"])
        return None


def multiplicity_bounds_to_text(lower, upper) -> str:
    """Turns the backend's bounds back into the text define_cardinality expects:
    (1, 1) -> "1", (0, 1) -> "0..1", (0, None) -> "*", (1, None) -> "1..*"."""
    if upper is None:
        return "*" if lower == 0 else "1..*"
    if lower == upper:
        return str(lower)
    return f"{lower}..{upper}"


# TODO: implement different type of foreign models for differnt type of associations
def retrieve_foreign_models(node: str, diagram: str) -> List[Attribute]:
    """Function that retrieves relations from 'node' to other nodes in 'diagram'
    and builds foreign model attributes for these relations"""
    out = []
    for edge in diagram["edges"]:
        if edge["relation"]["type"] != "association":
            continue

        multiplicity = edge["relation"]["data"]["multiplicity"]
        multiplicity_source = multiplicity_bounds_to_text(multiplicity["source_lower"], multiplicity["source_upper"])
        multiplicity_target = multiplicity_bounds_to_text(multiplicity["target_lower"], multiplicity["target_upper"])

        if edge["source"] == node["id"] :
            foreign_model = Attribute(
                retrieve_class_name_by_id(edge["target"], diagram),
                AttributeType.FOREIGN_MODEL,
                enum_literals=None,
                cardinality=define_cardinality(multiplicity_source, multiplicity_target, node_is_source=True),
                derived=False,
                body=None,

            )
            if foreign_model:
                out.append(foreign_model)

        if edge["target"] == node["id"] :
            foreign_model = Attribute(
                retrieve_class_name_by_id(edge["source"], diagram),
                AttributeType.FOREIGN_MODEL,
                enum_literals=None,
                cardinality=define_cardinality(multiplicity_target, multiplicity_source, node_is_source=False),
                derived=False,
                body=None,

            )
            if foreign_model:
                out.append(foreign_model)
    return out


def retrieve_model_attributes(metadata: str, node: str) -> List[Attribute]:
    """Function that parses the attributes of a class node from JSON to a Python objects"""
    out = []

    for attribute in node["classifier"]["data"].get("attributes") or []:
        att_type = AttributeType.NONE
        enum_literals = None
        if attribute["type"] == "string":
            att_type = AttributeType.STRING
        elif attribute["type"] == "bool":
            att_type = AttributeType.BOOLEAN
        elif attribute["type"] == "int":
            att_type = AttributeType.INTEGER
        elif attribute["type"] == "enum":
            att_type = AttributeType.ENUM
            enum_literals = get_enum_literals(attribute.get("enum"))
        
        att = Attribute(
            name = attribute_name_sanitization(attribute["name"]),
            type = att_type,
            enum_literals = enum_literals,
            cardinality = None,
            derived = attribute.get("derived", False),
            body = attribute.get("body")
        )
        out.append(att)

    return out


def retrieve_model_custom_methods(node: str) -> List[CustomMethod]:
    """Function that parses the custom methods of a class node from JSON to a Python objects"""
    out = []
    for custom_method in node["classifier"]["data"].get("operations") or []:
        mtd = CustomMethod(
            name = custom_method_name_sanitization(custom_method["name"]),
            body = custom_method.get("body") or ""
        )
        out.append(mtd)
    
    return out
 

def retrieve_models(metadata: str) -> List[Model]:
    """Function that parses the class nodes of a class diagram from JSON to Python objects"""
    if metadata in ["", None]:
        raise Exception("Failed to retrieve models from metadata: metadata is empty")

    out = []
    try:
        if metadata:
            for diagram in json.loads(metadata)["diagrams"]:
                if diagram["type"] != "class":
                    continue
                for node in diagram["nodes"]:
                    if node["classifier"]["type"] != "class":
                        continue
                    cls = Model(
                        name = model_name_sanitization(node["classifier"]["data"]["name"]),
                        attributes = retrieve_model_attributes(metadata, node) + retrieve_foreign_models(node, diagram),
                        custom_methods = retrieve_model_custom_methods(node)
                    )
                    out.append(cls)
    except Exception as e:
        raise Exception("Failed to retrieve models from metadata: parsing error") from e
    
    return out


def main():
    if (len(sys.argv) != 5):
        raise Exception("Invalid number of system arguments.")
    TEMPLATE_PATH = "/usr/src/prototypes/backend/generation/templates/models.py.jinja2"
    OUTPUT_FILE_PATH = "/usr/src/prototypes/generated_prototypes/" + sys.argv[4] + "/" + project_name_sanitization(sys.argv[1]) + "/shared_models/models.py"

    metadata_path = sys.argv[2]
    with open(metadata_path, 'r', encoding='utf-8') as f:
        metadata = f.read()

    application_names = get_apps(metadata).split()

    data = {
        "project_name": sys.argv[1],
        "app_name": "shared_models",
        "models": retrieve_models(metadata),
        "authentication_present": sys.argv[3] == "True",
        "user_types": application_names
    }
    if generate_output_file(TEMPLATE_PATH, OUTPUT_FILE_PATH, data):
        return True
    
    raise Exception("Failed to generate shared_models/models.py")


if __name__ == "__main__":
    main()