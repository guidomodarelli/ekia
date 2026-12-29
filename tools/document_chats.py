"""How a conversation about an idea or a script reads in the terminal. The rules live in reloop/web/src/comun/document-chat.ts."""

AUTHOR_LABELS = {"person": "La persona", "claude": "Vos (Faro)"}


def print_conversation(messages, waiting):
    for message in messages:
        note = " (lo canceló, no lo respondas)" if message.get("cancelled") else (
            " (espera respuesta)" if message["id"] in waiting else "")
        print(f"  {AUTHOR_LABELS[message['author']]} ({message['at'][:16]}Z){note}: {message['text']}")
        if message.get("quote"):
            print(f"    Había elegido este fragmento: «{message['quote']}»")
