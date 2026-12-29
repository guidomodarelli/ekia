"""How a conversation about an idea or a script reads in the terminal. The rules live in reloop/web/src/comun/document-chat.ts."""

AUTHOR_LABELS = {"person": "La persona", "claude": "Vos (Faro)"}


def last_message(messages):
    """The newest message of the person that still waits. An answer to it covers everything before."""
    return next((message["id"] for message in reversed(messages)
                 if message["author"] == "person" and not message.get("cancelled")), "")


def print_conversation(messages):
    for message in messages:
        cancelled = " (lo canceló, no lo respondas)" if message.get("cancelled") else ""
        print(f"  {AUTHOR_LABELS[message['author']]} ({message['at'][:16]}Z){cancelled}: {message['text']}")
        if message.get("quote"):
            print(f"    Había elegido este fragmento: «{message['quote']}»")
