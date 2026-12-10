from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('testdb', '0060_add_openai_embedding_source'),
    ]

    operations = [
        migrations.AlterField(
            model_name='embeddingmodel',
            name='model_source',
            field=models.CharField(choices=[('ollama', 'ollama'), ('sentence-transformer', 'sentence-transformer'), ('huggingface', 'huggingface'), ('openai', 'openai'), ('openai-compatible', 'openai-compatible')], default='ollama', max_length=40),
        ),
    ]
