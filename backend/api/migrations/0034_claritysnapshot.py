from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("api", "0033_songidquota"),
    ]

    operations = [
        migrations.CreateModel(
            name="ClaritySnapshot",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("day", models.DateField(help_text="UTC date the 24 hours ended on")),
                ("dimension", models.CharField(blank=True, default="", max_length=40)),
                ("payload", models.JSONField()),
                ("fetched_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "ordering": ["-day", "dimension"],
                "unique_together": {("day", "dimension")},
            },
        ),
    ]
