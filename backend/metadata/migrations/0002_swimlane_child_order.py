from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("metadata", "0001_initial")]

    operations = [
        migrations.AddField(
            model_name="swimlane",
            name="child_order",
            field=models.JSONField(blank=True, default=list),
        ),
    ]
