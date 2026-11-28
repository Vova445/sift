// Expo Go can enter this bundle before React Native's core globals are installed.
// Restore globals first, then timers and networking, before loading Expo or app modules.
import 'react-native/Libraries/Core/setUpGlobals';
import 'react-native/Libraries/Core/setUpPerformance';
import 'react-native/Libraries/Core/setUpTimers';
import 'react-native/Libraries/Core/setUpXHR';
import { registerRootComponent } from 'expo';
import App from './App';

registerRootComponent(App);
