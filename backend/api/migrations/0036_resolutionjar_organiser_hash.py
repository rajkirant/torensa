from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("api", "0035_resolutionjar"),
    ]

    operations = [
        migrations.AddField(
            model_name="resolutionjar",
            name="organiser_hash",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
    ]
