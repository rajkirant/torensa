"""Study Notes: subjects (groups) holding topics and their explanations.

Signed-out visitors keep their notes in the browser. These endpoints store
them in the account once signed in, so they follow the user between devices.
"""

from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from ..models import StudyGroup, StudyNote

GROUP_NAME_MAX = 100
TITLE_MAX = 200
BODY_MAX = 20000
# Caps for one browser-to-account import.
IMPORT_MAX_GROUPS = 200
IMPORT_MAX_NOTES = 5000


def _serialize_note(note):
    return {
        "id": note.id,
        "title": note.title,
        "body": note.body,
        "favourite": note.favourite,
        "updatedAt": note.updated_at.isoformat(),
    }


def _serialize_group(group):
    return {
        "id": group.id,
        "name": group.name,
        "notes": [_serialize_note(note) for note in group.notes.all()],
    }


def _error(message, code=status.HTTP_400_BAD_REQUEST):
    return Response({"error": message}, status=code)


def _clean_group_name(value):
    """Returns (name, error)."""
    if not isinstance(value, str) or not value.strip():
        return None, "Group name is required."
    name = " ".join(value.split())
    if len(name) > GROUP_NAME_MAX:
        return None, f"Group name must be at most {GROUP_NAME_MAX} characters."
    return name, None


def _clean_title(value):
    if not isinstance(value, str) or not value.strip():
        return None, "Topic is required."
    title = value.strip()
    if len(title) > TITLE_MAX:
        return None, f"Topic must be at most {TITLE_MAX} characters."
    return title, None


def _clean_body(value):
    if value is None:
        return "", None
    if not isinstance(value, str):
        return None, "Explanation must be text."
    body = value.strip("\n").rstrip()
    if len(body) > BODY_MAX:
        return None, f"Explanation must be at most {BODY_MAX} characters."
    return body, None


def _name_taken(user, name, exclude_id=None):
    groups = StudyGroup.objects.filter(user=user, name__iexact=name)
    if exclude_id is not None:
        groups = groups.exclude(id=exclude_id)
    return groups.exists()


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def study_groups_view(request):
    if request.method == "GET":
        groups = StudyGroup.objects.filter(user=request.user).prefetch_related("notes")
        return Response([_serialize_group(group) for group in groups])

    name, error = _clean_group_name(request.data.get("name"))
    if error:
        return _error(error)
    if _name_taken(request.user, name):
        return _error("You already have a group with this name.")
    group = StudyGroup.objects.create(user=request.user, name=name)
    return Response(_serialize_group(group), status=status.HTTP_201_CREATED)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def study_group_detail_view(request, group_id):
    group = StudyGroup.objects.filter(id=group_id, user=request.user).first()
    if not group:
        return _error("Group not found.", status.HTTP_404_NOT_FOUND)

    if request.method == "DELETE":
        group.delete()
        return Response({"success": True})

    name, error = _clean_group_name(request.data.get("name"))
    if error:
        return _error(error)
    if _name_taken(request.user, name, exclude_id=group.id):
        return _error("You already have a group with this name.")
    group.name = name
    group.save(update_fields=["name"])
    return Response(_serialize_group(group))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def study_note_create_view(request, group_id):
    group = StudyGroup.objects.filter(id=group_id, user=request.user).first()
    if not group:
        return _error("Group not found.", status.HTTP_404_NOT_FOUND)
    title, error = _clean_title(request.data.get("title"))
    if error:
        return _error(error)
    body, error = _clean_body(request.data.get("body"))
    if error:
        return _error(error)
    note = StudyNote.objects.create(group=group, title=title, body=body)
    return Response(_serialize_note(note), status=status.HTTP_201_CREATED)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def study_note_detail_view(request, note_id):
    note = (
        StudyNote.objects.select_related("group")
        .filter(id=note_id, group__user=request.user)
        .first()
    )
    if not note:
        return _error("Topic not found.", status.HTTP_404_NOT_FOUND)

    if request.method == "DELETE":
        note.delete()
        return Response({"success": True})

    if not any(key in request.data for key in ("title", "body", "groupId", "favourite")):
        return _error("Nothing to update.")
    fields = []
    if "favourite" in request.data:
        favourite = request.data.get("favourite")
        if not isinstance(favourite, bool):
            return _error("favourite must be true or false.")
        note.favourite = favourite
        fields.append("favourite")
    if "title" in request.data:
        title, error = _clean_title(request.data.get("title"))
        if error:
            return _error(error)
        note.title = title
        fields.append("title")
    if "body" in request.data:
        body, error = _clean_body(request.data.get("body"))
        if error:
            return _error(error)
        note.body = body
        fields.append("body")
    if "groupId" in request.data:
        target = StudyGroup.objects.filter(
            id=request.data.get("groupId"), user=request.user
        ).first()
        if not target:
            return _error("Group not found.", status.HTTP_404_NOT_FOUND)
        note.group = target
        fields.append("group")
    if set(fields) - {"favourite"}:
        fields.append("updated_at")  # starring a topic is not an edit
    note.save(update_fields=fields)
    return Response(_serialize_note(note))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def study_notes_import_view(request):
    """Copies notes kept in the browser into the account.

    Body: {"groups": [{"name": str, "notes": [{"title": str, "body": str, "favourite": bool}]}]}
    ("favourite" is optional).
    Groups are matched by name, case-insensitively, so importing into an
    account that already has "Java" adds to it. A note whose topic and
    explanation both match an existing note in that group is skipped, so
    importing twice does not create duplicates (a star on the skipped copy is
    kept). All or nothing.
    """
    groups_in = request.data.get("groups")
    if not isinstance(groups_in, list):
        return _error("Expected a list of groups.")
    if len(groups_in) > IMPORT_MAX_GROUPS:
        return _error(f"At most {IMPORT_MAX_GROUPS} groups can be imported at once.")

    cleaned = []
    total_notes = 0
    for raw_group in groups_in:
        if not isinstance(raw_group, dict):
            return _error("Each group must be an object.")
        name, error = _clean_group_name(raw_group.get("name"))
        if error:
            return _error(error)
        raw_notes = raw_group.get("notes") or []
        if not isinstance(raw_notes, list):
            return _error("Each group's notes must be a list.")
        notes = []
        for raw_note in raw_notes:
            if not isinstance(raw_note, dict):
                return _error("Each note must be an object.")
            title, error = _clean_title(raw_note.get("title"))
            if error:
                return _error(error)
            body, error = _clean_body(raw_note.get("body"))
            if error:
                return _error(error)
            favourite = raw_note.get("favourite", False)
            if not isinstance(favourite, bool):
                return _error("favourite must be true or false.")
            notes.append((title, body, favourite))
        total_notes += len(notes)
        if total_notes > IMPORT_MAX_NOTES:
            return _error(f"At most {IMPORT_MAX_NOTES} topics can be imported at once.")
        cleaned.append((name, notes))

    added_groups = 0
    added_notes = 0
    with transaction.atomic():
        for name, notes in cleaned:
            group = StudyGroup.objects.filter(user=request.user, name__iexact=name).first()
            if group is None:
                group = StudyGroup.objects.create(user=request.user, name=name)
                added_groups += 1
            existing = {(title, body): note_id for note_id, title, body in group.notes.values_list("id", "title", "body")}
            new_notes = []
            star_existing = []
            for title, body, favourite in notes:
                if (title, body) in existing:
                    if favourite and existing[(title, body)] is not None:
                        star_existing.append(existing[(title, body)])
                    continue
                existing[(title, body)] = None
                new_notes.append(StudyNote(group=group, title=title, body=body, favourite=favourite))
            StudyNote.objects.bulk_create(new_notes)
            if star_existing:
                StudyNote.objects.filter(id__in=star_existing).update(favourite=True)
            added_notes += len(new_notes)

    groups = StudyGroup.objects.filter(user=request.user).prefetch_related("notes")
    return Response(
        {
            "addedGroups": added_groups,
            "addedNotes": added_notes,
            "groups": [_serialize_group(group) for group in groups],
        }
    )
