import { FlatList, Image, Pressable, StyleSheet, Text, View } from "react-native";
import notices from "../about/licences.generated.json";
import { APACHE, BSD, BSL, ISC, MIT } from "../about/licenceTexts";
import { colors } from "../theme";

type Notice = { name: string; version: string; licence: string; copyright: string };
const list = notices as Notice[];
const version = require("../../app.json").expo.version as string;

/** About TriangleOS, plus the open-source notices the bundled software's licences require. */
export default function AboutScreen({ onBack }: { onBack: () => void }) {
  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={{ padding: 16 }}
      data={list}
      keyExtractor={(n) => n.name}
      ListHeaderComponent={
        <View>
          <Pressable onPress={onBack} accessibilityRole="button"><Text style={styles.link}>‹ Back</Text></Pressable>
          <Image source={require("../../assets/wordmark.png")} style={styles.wordmark} resizeMode="contain" accessibilityLabel="TriangleOS" />
          <Text style={styles.body}>Triangle LLM {version}</Text>
          <Text style={styles.body}>Finsec Associates Limited, trading as TriangleOS.</Text>
          <Text style={styles.body}>Offline chat runs on this phone. Online chat uses your TriangleOS account and llm.triangleos.com.</Text>
          <Text style={styles.h2}>Open-source licences</Text>
          <Text style={styles.note}>This app is built with the open-source software and open models below. Their licences ask us to show these notices.</Text>
        </View>
      }
      renderItem={({ item }) => (
        <View style={styles.row}>
          <Text style={styles.name}>{item.name}{item.version ? ` ${item.version}` : ""}</Text>
          <Text style={styles.note}>{item.licence}{item.copyright ? ` · ${item.copyright}` : ""}</Text>
        </View>
      )}
      ListFooterComponent={
        <View>
          <Text style={styles.h3}>MIT licence</Text><Text style={styles.legal}>{MIT}</Text>
          <Text style={styles.h3}>BSD-2-Clause and BSD-3-Clause</Text><Text style={styles.legal}>{BSD}</Text>
          <Text style={styles.h3}>ISC and 0BSD</Text><Text style={styles.legal}>{ISC}</Text>
          <Text style={styles.h3}>Apache License 2.0</Text><Text style={styles.legal}>{APACHE}</Text>
          <Text style={styles.h3}>Boost Software License 1.0</Text><Text style={styles.legal}>{BSL}</Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  link: { color: colors.muted, paddingVertical: 4 },
  wordmark: { width: 183, height: 34, marginVertical: 16 },
  body: { color: colors.text, marginBottom: 6 },
  h2: { color: colors.text, fontSize: 18, fontWeight: "700", marginTop: 20, marginBottom: 6 },
  h3: { color: colors.text, fontWeight: "700", marginTop: 16, marginBottom: 4 },
  row: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border },
  name: { color: colors.text, fontSize: 13 },
  note: { color: colors.muted, fontSize: 12 },
  legal: { color: colors.muted, fontSize: 11 },
});
