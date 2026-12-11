from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("api", "0031_studygroup_studynote"),
    ]

    operations = [
        migrations.AddField(
            model_name="studynote",
            name="favourite",
            field=models.BooleanField(default=False),
        ),
    ]
