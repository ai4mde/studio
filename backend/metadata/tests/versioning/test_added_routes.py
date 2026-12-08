"""
    Tests for the routes added during the frontend migration:
    deleting a release, exporting a project, and exporting/importing systems.
"""
import json

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase

from config.auth import create_token
from diagram.models import Diagram, Node
from metadata.models import (
    Category,
    Interface,
    Classifier,
    EndpointLabel,
    Multiplicity,
    Project,
    Relation,
    Release,
    System,
)
from metadata.services.versioning import create_release


METADATA_URL = "/api/v1/metadata"


class AddedVersioningRoutesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.project = Project.objects.create(name="Shop")
        cls.orders = System.objects.create(project=cls.project, name="Orders")
        cls.billing = System.objects.create(project=cls.project, name="Billing")

        cls.order = Classifier.create(
            system_id=cls.orders.pk, classifier_type="class", data={"name": "Order"}
        )
        cls.line = Classifier.create(
            system_id=cls.orders.pk, classifier_type="class", data={"name": "OrderLine"}
        )
        cls.relation = Relation.create(
            system_id=cls.orders.pk,
            source_id=cls.order.pk,
            target_id=cls.line.pk,
            relation_type="association",
            data={
                "label": "has",
                "multiplicity": {
                    "source_lower": 1,
                    "source_upper": 1,
                    "target_lower": 0,
                    "target_upper": None,
                },
            },
        )
        cls.diagram = Diagram.objects.create(system=cls.orders, name="Orders", type="classes")
        Node.objects.create(diagram=cls.diagram, classifier=cls.order)
        Node.objects.create(diagram=cls.diagram, classifier=cls.line)

        Classifier.create(
            system_id=cls.billing.pk, classifier_type="class", data={"name": "Invoice"}
        )

        cls.target = Project.objects.create(name="Target")

        get_user_model().objects.create_user(
            username="added-routes-tester", password="test-password"
        )

    def setUp(self):
        _, token = create_token("added-routes-tester", "test-password")
        self.client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"

    def _upload(self, url, data, **fields):
        file = SimpleUploadedFile(
            "upload.json",
            json.dumps(data).encode("utf-8"),
            content_type="application/json",
        )
        return self.client.post(url, data={"file": file, **fields})

    # Deleting a release

    def test_delete_release(self):
        release = create_release(self.project.pk, "v1")

        response = self.client.delete(f"{METADATA_URL}/releases/{release.pk}/")

        self.assertEqual(response.status_code, 204, response.content)
        self.assertFalse(Release.objects.filter(pk=release.pk).exists())
        self.project.refresh_from_db()
        self.assertIsNone(self.project.current_release)

    # Exporting a project

    def test_project_export_can_be_imported_again(self):
        response = self.client.get(f"{METADATA_URL}/projects/{self.project.pk}/export/")
        self.assertEqual(response.status_code, 200, response.content)
        snapshot = json.loads(response.content)
        self.assertEqual(snapshot["project_id"], str(self.project.pk))

        response = self.client.delete(f"{METADATA_URL}/projects/{self.project.pk}/")
        self.assertEqual(response.status_code, 204, response.content)

        response = self._upload(f"{METADATA_URL}/projects/import/", snapshot)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            set(System.objects.filter(project_id=self.project.pk).values_list("name", flat=True)),
            {"Orders", "Billing"},
        )

    def test_deleting_a_project_removes_its_multiplicities_and_labels(self):
        association = self.relation.association

        response = self.client.delete(f"{METADATA_URL}/projects/{self.project.pk}/")

        self.assertEqual(response.status_code, 204, response.content)
        self.assertFalse(Multiplicity.objects.filter(pk=association.multiplicity_id).exists())
        self.assertFalse(EndpointLabel.objects.filter(pk=association.labels_id).exists())

    # Interface component routes are not swallowed by /interfaces/{id}/

    def test_interface_component_can_be_created(self):
        interface = Interface.objects.create(
            system=self.orders, name="Shop", description=""
        )

        response = self.client.post(
            f"{METADATA_URL}/interfaces/categories/",
            {"interface_id": str(interface.pk), "name": "Orders"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(Category.objects.filter(interface=interface).exists())
