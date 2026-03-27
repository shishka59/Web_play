import React from 'react';
import {Route, Routes, useLocation} from 'react-router-dom';
import AudioPlayer from "./pages/AudioPlayer";


export const App = () => {
    const location = useLocation()
    return (
        <Routes location={location}>
            <Route path="/" element={<AudioPlayer/>}/>
        </Routes>
    );
}

export default App;
