package app.panel.dashboard

import app.panel.dashboard.data.api.PanelJson
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

/** Réponses enregistrées de l'API factice (scripts/fixtures.mjs) et résultats calculés par le site (scripts/golden.mjs). */
object TestData {
    private fun load(name: String): JsonObject =
        PanelJson.parseToJsonElement(javaClass.getResource("/$name")!!.readText()).jsonObject

    val fixtures by lazy { load("fixtures.json") }
    val golden by lazy { load("golden.json") }

    fun body(path: String): JsonElement =
        fixtures.getValue("responses").jsonObject.getValue("GET $path").jsonObject.getValue("body")
}
