from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("diagram", "0001_initial")]

    operations = [
        migrations.AddField(
            model_name="edge",
            name="source_offset",
            field=models.JSONField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="edge",
            name="target_offset",
            field=models.JSONField(blank=True, null=True),
        ),
    ]
