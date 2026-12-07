from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("api", "0029_covertemplate_options"),
    ]

    operations = [
        migrations.CreateModel(
            name="ScamTrendSnapshot",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("edition", models.CharField(db_index=True, default="global", max_length=20)),
                ("data", models.JSONField()),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
    ]
