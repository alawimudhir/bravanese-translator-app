import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { TranslatorScreen } from './TranslatorScreen';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <TranslatorScreen />
    </SafeAreaProvider>
  );
}
