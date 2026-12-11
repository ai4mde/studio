from typing import List, Dict
from utils.sanitization import app_name_sanitization, model_name_sanitization, category_name_sanitization, attribute_name_sanitization
from utils.definitions.application_component import ApplicationComponent
from utils.definitions.section_component import SectionComponent, SectionAttribute, SectionCustomMethod
from utils.definitions.page import Page
from utils.definitions.category import Category
from utils.definitions.model import AttributeType, Model, Cardinality, define_cardinality
from utils.definitions.styling import Styling, StyleType
from utils.definitions.settings import Settings
import json
from uuid import uuid4


def get_apps(metadata: str) -> str:
    '''Returns a string with all application component names, and spaces inbetween'''
    apps = []
    
    try:
        if metadata:
            for interface in json.loads(metadata)["interfaces"]:
                apps.append(app_name_sanitization(interface["name"]))
    except:
        raise Exception("Failed to retrieve names of interfaces")
    return " ".join(apps)


def authentication_is_present(metadata: str) -> bool:
    '''Returns true if authentication is enabled in the metadata'''

    if metadata in ["", None]:
        raise Exception("Metadata is empty")
    
    metadata_json = json.loads(metadata)
    if "useAuthentication" in metadata_json:
        return metadata_json["use_authentication"]
    
    return False


def get_enum_literals(enum: dict | None) -> list[str]:
    if not enum:
        return []

    literals = sorted(
        enum["literals"],
        key=lambda literal: literal["order"]
    )

    return [literal["value"] for literal in literals]


def find_model_by_class_ptr(metadata: str, class_id: str) -> str | None:
    for diagram in json.loads(metadata)["diagrams"]:
        if diagram["type"] != "class":
            continue
        for node in diagram["nodes"]:
            classifier = node["classifier"]
            if classifier["id"] == class_id:
                return model_name_sanitization(classifier["data"]["name"])
    return None


def find_model_by_id(metadata: str, class_id: str) -> str | None:
    for diagram in json.loads(metadata)["diagrams"]:
        if diagram["type"] != "class":
            continue

        for node in diagram["nodes"]:
            classifier = node["classifier"]

            if node["id"] == class_id and classifier["type"] == "class":
                return model_name_sanitization(classifier["data"]["name"])

    return None


def find_model_id_by_class_ptr(metadata: str, class_ptr: str) -> str | None:
    for diagram in json.loads(metadata)["diagrams"]:
        if diagram["type"] != "class":
            continue

        for node in diagram["nodes"]:
            if node["classifier"]["id"] == class_ptr:
                return node["id"]

    return None


SOURCE_ACCEPTABLE_CARDINALITIES = [
    Cardinality.ZERO_MANY_TO_ONE,
    Cardinality.ONE_MANY_TO_ONE
    # TODO: maybe more?
]
TARGET_ACCEPTABLE_CARDINALITIES = [
    Cardinality.ONE_TO_ZERO_MANY,
    Cardinality.ONE_TO_ONE_MANY
    # TODO: maybe more?
]


def multiplicity_to_string(lower: int, upper: int | None) -> str:
    values = {
        (1, 1): "1",
        (0, 1): "0..1",
        (0, None): "0..*",
        (1, None): "1..*"
    }
    
    if (lower, upper) not in values:
        raise Exception(f"Invalid multiplicity: {lower}..{upper}")

    return values[(lower, upper)]

def find_parent_models_by_id(metadata: str, primary_class_class_ptr: str) -> List[str]:
    out = []
    primary_class_id = find_model_id_by_class_ptr(metadata, primary_class_class_ptr)

    for diagram in json.loads(metadata)["diagrams"]:
        if diagram["type"] != "class":
            continue

        for edge in diagram["edges"]:
            relation = edge["relation"]

            if relation["type"] != "association":
                continue
                
            multiplicity = relation["data"]["multiplicity"]
            source = multiplicity_to_string(
                multiplicity["source_lower"],
                multiplicity["source_upper"]
            )
            target = multiplicity_to_string(
                multiplicity["target_lower"],
                multiplicity["target_upper"],
            )
        
            if edge["source"] == primary_class_id:
                cardinality = define_cardinality(
                    source, target, node_is_source=True
                )
                model_name = find_model_by_id(metadata, edge["target"])
                if model_name and cardinality in SOURCE_ACCEPTABLE_CARDINALITIES:
                    out.append(model_name_sanitization(model_name))
            if edge["target"] == primary_class_id:
                cardinality = define_cardinality(
                    source, target, node_is_source=False
                )
                model_name = find_model_by_id(metadata, edge["source"])
                if model_name and cardinality in TARGET_ACCEPTABLE_CARDINALITIES:
                    out.append(model_name_sanitization(model_name))
    return out


def retrieve_section_attributes(metadata: str, section: str) -> List[SectionAttribute]:
    if not section:
        return []
    if "attributes" not in section:
        return []
    
    out = []
    section_attributes = sorted(section["attributes"], key=lambda sa: sa.get("order", 0))
    for section_attribute in section_attributes:
        attribute = section_attribute["attribute"]
        attribute_type = None
        enum_literals = None
        if attribute["type"] == "string":
            attribute_type  = AttributeType.STRING
        elif attribute["type"] == "int":
            attribute_type  = AttributeType.INTEGER
        elif attribute["type"] == "bool":
            attribute_type  = AttributeType.BOOLEAN
        elif attribute["type"] == "enum":
            attribute_type  = AttributeType.ENUM
            enum_literals = get_enum_literals(attribute.get("enum"))

        att = SectionAttribute(
            name = attribute_name_sanitization(attribute["name"]),
            type = attribute_type,
            enum_literals = enum_literals,
            updatable = True, # TODO: frontend management of updatable attributes
            derived = attribute.get("derived", False)
        )
        out.append(att)

    return out


def retrieve_section_custom_methods(section: str) -> List[str]:
    if not section:
        return []
    if "operations" not in section:
        return []
    
    out = []
    for section_operation in section["operations"]:
        custom_method = section_operation["operation"]
        mtd = SectionCustomMethod(
            name = custom_method["name"],
            body = custom_method.get("body") or ""
        )
        out.append(mtd)
    
    return out


def retrieve_section_components(application_name: str, page_name: str, metadata: str) -> List[SectionComponent]:
    '''Function that retrieves the section components corresponding to page_name from
    metadata and returns a list of SectionComponent objects.'''
    if metadata in ["", None]:
        raise Exception("Failed to retrieve section components from metadata: metadata is empty")
    
    out = []
    try:
        for application_component in json.loads(metadata)["interfaces"]:
            if app_name_sanitization(application_component["name"]) != application_name:
                continue
            
            if not application_component.get("pages"): # no pages in interface
                return []

            for page in application_component["pages"]:
                if page["name"] != page_name:
                    continue

                page_sections = sorted(page.get("page_sections") or [], key=lambda ps: ps.get("order", 0))
                for page_section in page_sections:
                    section = None
                    page_section_id = page_section["section"]
                    for application_section in application_component.get("sections") or []:
                        if application_section["id"] == page_section_id:
                            section = application_section
                    
                    if not section:
                        continue

                    sec = SectionComponent(
                        id = section["id"],
                        name = section["name"],
                        application = application_name,
                        page = page_name,
                        primary_model = find_model_by_class_ptr(metadata, section["uml_class"]), # TODO: there might be a quicker method than this
                        parent_models = find_parent_models_by_id(metadata, section["uml_class"]), # TODO: quicker method?
                        attributes = retrieve_section_attributes(metadata, section),
                        has_create_operation = section["allow_create"],
                        has_delete_operation = section["allow_delete"],
                        has_update_operation = section["allow_update"],
                        custom_methods = retrieve_section_custom_methods(section),
                        text = section.get("text") or ""
                    )
                    out.append(sec)
            return out
    except Exception as e:
        raise Exception("Failed to retrieve section components from metadata: parsing error") from e

    return out


def retrieve_categories(application_name: str, metadata: str) -> List[Category]:
    '''Function that retrieves the categories corresponding to application_name from
    metadata and returns a list of Category objects.'''
    
    if metadata in ["", None]:
        raise Exception("Failed to retrieve pages from metadata: metadata is empty")
    
    out = []

    try:
        for application_component in json.loads(metadata)["interfaces"]:
            if not application_component.get("categories"): # empty interface
                continue
            if app_name_sanitization(application_component["name"]) != application_name:
                continue

            for category in application_component["categories"]:
                cat = Category(
                    id = category["id"],
                    name = category["name"],
                )
                out.append(cat)
    except:
        raise Exception("Failed to retrieve pages from metadata: parsing error")

    return out

def find_category_name_by_id(application_component: dict, category_id: str) -> str | None:
    for category in application_component.get("categories") or []:
        if category["id"] == category_id:
            return category["name"]
    return None


def find_action_name_by_id(metadata: str, action_id: str) -> str | None:
    for diagram in json.loads(metadata)["diagrams"]:
        if diagram["type"] != "activity":
            continue
        for node in diagram["nodes"]:
            classifier = node["classifier"]
            if classifier["id"] == action_id and classifier["type"] == "action":
                return classifier["data"]["name"]
    return None

def retrieve_pages(application_name: str, metadata: str) -> List[Page]:
    '''Function that retrieves the pages corresponding to application_name from
    metadata and returns a list of Page objects.'''
    
    if metadata in ["", None]:
        raise Exception("Failed to retrieve pages from metadata: metadata is empty")
    
    out = []

    try:
        for application_component in json.loads(metadata)["interfaces"]:
            if not application_component.get("pages"): # empty interface
                continue
            sanitized_application_label = app_name_sanitization(application_component["name"])
            if sanitized_application_label != application_name:
                continue

            for page in application_component["pages"]:
                category = None
                if page.get("category"):
                    category = find_category_name_by_id(application_component, page["category"])
                pg = Page(
                    id = page["id"],
                    name = page["name"],
                    application = sanitized_application_label,
                    category = category,
                    activity_name = find_action_name_by_id(metadata, page["action"]) if page.get("action") else None,
                    type = page.get("type") or "normal",
                    section_components = retrieve_section_components(application_name=application_name, page_name=page["name"], metadata=metadata)
                )
                out.append(pg)
    except Exception as e:
        raise Exception("Failed to retrieve pages from metadata: parsing error") from e

    return out


## TODO REWRITE: Continue rewriting from here
def retrieve_models_on_pages(application_component: ApplicationComponent) -> dict[Page, Dict[str, List[Model]]]:
    '''Function that returns all primary models & foreign/parent models on pages inside
    application_component'''
    out: dict[Page, Dict[str, List[Model]]] = {}

    for page in application_component.pages:
        if page not in out:
            out[page] = {'primary_models': [], 'parent_models': []}
        for section_component in page.section_components:
            out[page]['primary_models'].append(section_component.primary_model)
            for parent_model in section_component.parent_models:
                out[page]['parent_models'].append(parent_model)
    return out


def retrieve_styling(application_name: str, metadata: str)  -> Styling:
    if metadata in ["", None]:
        raise Exception("Failed to retrieve styling from metadata: metadata is empty")
    
    style_type = None
    radius = None
    background_color = None
    accent_color = None
    text_color = None
    
    try:
        for application_component in json.loads(metadata)["interfaces"]:
            if app_name_sanitization(application_component["name"]) != application_name:
                continue

            styling = application_component

            if "style" not in styling:
                style_type = StyleType.BASIC
            elif styling["style"] == "basic":
                style_type = StyleType.BASIC
            elif styling["style"] == "abstract":
                style_type = StyleType.ABSTRACT
            elif styling["style"] == "modern":
                style_type = StyleType.MODERN

            if "radius" not in styling:
                radius = 10
            else:
                radius = styling["radius"]
            if "background_color" not in styling:
                background_color = "#FFFFFF"
            else:
                background_color = styling["background_color"]
            if "accent_color" not in styling:
                accent_color = "#777777"
            else:
                accent_color = styling["accent_color"]
            if "text_color" not in styling:
                text_color = "#000000"
            else:
                text_color = styling["text_color"]

            return Styling(
                style_type = style_type,
                radius = radius,
                text_color = text_color,
                accent_color = accent_color,
                background_color = background_color
            )
    except Exception as e:
        print(f"Error occurred while retrieving styling: {e}")

def retrieve_settings(application_name: str, metadata: str) -> Settings:
    if metadata in ["", None]:
        raise Exception("Failed to retrieve styling from metadata: metadata is empty")
    
    manager_access = False
    try:
        for application_component in json.loads(metadata)["interfaces"]:
            if app_name_sanitization(application_component["name"]) != application_name:
                continue
            return Settings(
                manager_access=application_component.get("manager_access", False)
            )
    except Exception as e:
        print(f"Error occurred while retrieving settings: {e}")
    

def retrieve_manager_roles(metadata: str) -> List[str]:
    if metadata in ["", None]:
        raise Exception("Failed to retrieve manager roles from metadata: metadata is empty")
    manager_roles = []
    for application_component in json.loads(metadata)["interfaces"]:
        if "settings" not in application_component['value']['data']:
            continue
        settings = application_component["value"]["data"]["settings"]
        if "managerAccess" not in settings or not settings["managerAccess"]:
            continue
        manager_roles.append(app_name_sanitization(application_component["label"]))
    return manager_roles


def get_application_component(project_name: str, application_name: str, metadata: str, authentication_present: bool) -> ApplicationComponent:
    '''Function that builds an ApplicationComponent object for application_name
    from metadata.'''
    pages = retrieve_pages(application_name=application_name, metadata=metadata)
    categories = retrieve_categories(application_name=application_name, metadata=metadata)
    settings = retrieve_settings(application_name=application_name, metadata=metadata)
    styling = retrieve_styling(application_name=application_name, metadata=metadata)

    return ApplicationComponent(
        id = uuid4(), # TODO: retrieve frontend id from metadata
        project = project_name,
        name = application_name,
        categories = categories,
        pages = pages,
        settings = settings,
        styling = styling,
        authentication_present = authentication_present
    )