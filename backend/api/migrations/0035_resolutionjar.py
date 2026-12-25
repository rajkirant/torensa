import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("api", "0034_claritysnapshot"),
    ]

    operations = [
        migrations.CreateModel(
            name="ResolutionJar",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("code", models.CharField(max_length=16, unique=True)),
                ("title", models.CharField(max_length=80)),
                ("reveal_at", models.DateTimeField()),
                ("client_ip", models.GenericIPAddressField(blank=True, db_index=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("expires_at", models.DateTimeField(db_index=True)),
            ],
        ),
        migrations.CreateModel(
            name="JarResolution",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("text", models.CharField(max_length=200)),
                ("owner_hash", models.CharField(db_index=True, max_length=64)),
                ("client_ip", models.GenericIPAddressField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("jar", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="resolutions", to="api.resolutionjar")),
            ],
        ),
    ]
