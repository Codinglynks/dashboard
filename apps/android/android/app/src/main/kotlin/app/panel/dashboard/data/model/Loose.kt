package app.panel.dashboard.data.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonTransformingSerializer
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/*
 * École Directe et Pronote renvoient le même champ tantôt en nombre, en texte ou en booléen. Ces lecteurs acceptent les
 * trois et ne font jamais échouer une page entière pour un champ inattendu.
 */

private fun JsonElement.text(): String? = (this as? JsonPrimitive)?.contentOrNull

object LooseString : JsonTransformingSerializer<String>(String.serializer()) {
    override fun transformDeserialize(element: JsonElement) = JsonPrimitive(element.text().orEmpty())
}

object LooseLong : JsonTransformingSerializer<Long>(Long.serializer()) {
    override fun transformDeserialize(element: JsonElement) =
        JsonPrimitive(element.text()?.toDoubleOrNull()?.toLong() ?: 0L)
}

object LooseBoolean : JsonTransformingSerializer<Boolean>(Boolean.serializer()) {
    override fun transformDeserialize(element: JsonElement): JsonElement {
        val primitive = element as? JsonPrimitive
        return JsonPrimitive(primitive?.booleanOrNull ?: (primitive?.contentOrNull == "1"))
    }
}

/** Objet attendu mais remplacé par une chaîne ou un tableau vide : `null`. */
abstract class ObjectOrNull<T : Any>(type: KSerializer<T>) : KSerializer<T?> {
    private val delegate = type
    override val descriptor = delegate.descriptor

    override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): T? {
        val json = decoder as kotlinx.serialization.json.JsonDecoder
        val element = json.decodeJsonElement()
        if (element !is kotlinx.serialization.json.JsonObject) return null
        return json.json.decodeFromJsonElement(delegate, element)
    }

    override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: T?) {
        if (value == null) encoder.encodeString("") else delegate.serialize(encoder, value)
    }
}
