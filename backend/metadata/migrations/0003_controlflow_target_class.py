import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("metadata", "0002_swimlane_child_order")]

    operations = [
        migrations.AddField(
            model_name="controlflow",
            name="target_class",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="control_flows",
                to="metadata.classclassifier",
            ),
        ),
    ]
